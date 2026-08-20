"""Shopee orders — REST routes.

Read access needs a logged-in user; settings/mappings/sync need
``settings:update`` (the module drives the print queue, so configuring it
is an admin concern). The IMAP password is stored with ``mfa_encrypt`` and
never returned to clients.
"""

from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.routes.settings import get_setting, set_setting
from backend.app.core.auth import Permission, RequirePermissionIfAuthEnabled, get_current_active_user
from backend.app.core.database import get_db
from backend.app.core.encryption import is_encryption_active, mfa_decrypt, mfa_encrypt
from backend.app.models.archive import PrintArchive
from backend.app.models.library import LibraryFile
from backend.app.models.printer import Printer
from backend.app.models.shopee import ShopeeColorAlias, ShopeeOrder, ShopeeProductMapping
from backend.app.models.user import User
from backend.app.schemas.shopee import (
    ShopeeColorAliasCreate,
    ShopeeColorAliasResponse,
    ShopeeMappingCreate,
    ShopeeMappingResponse,
    ShopeeOrderResponse,
    ShopeeOrderUpdate,
    ShopeeSettings,
    ShopeeSettingsResponse,
    ShopeeSyncResult,
)
from backend.app.services.shopee_service import fetch_shopee_emails, queue_order_now, sync_orders

_logger = logging.getLogger(__name__)

router = APIRouter(prefix="/shopee", tags=["shopee"])

_SETTINGS_KEYS = {
    "enabled": "shopee_poll_enabled",
    "imap_host": "shopee_imap_host",
    "imap_user": "shopee_imap_user",
    "imap_password": "shopee_imap_password",
    "poll_interval_minutes": "shopee_poll_interval_minutes",
    "since_days": "shopee_since_days",
}


async def load_shopee_settings(db: AsyncSession) -> ShopeeSettings:
    """Read module settings; the password comes back decrypted for IMAP use."""
    s = ShopeeSettings()
    s.enabled = (await get_setting(db, _SETTINGS_KEYS["enabled"])) == "true"
    s.imap_host = (await get_setting(db, _SETTINGS_KEYS["imap_host"])) or "imap.gmail.com"
    s.imap_user = (await get_setting(db, _SETTINGS_KEYS["imap_user"])) or ""
    stored_pw = await get_setting(db, _SETTINGS_KEYS["imap_password"])
    if stored_pw:
        try:
            s.imap_password = mfa_decrypt(stored_pw) if is_encryption_active() else stored_pw
        except Exception:
            s.imap_password = stored_pw
    try:
        s.poll_interval_minutes = int(await get_setting(db, _SETTINGS_KEYS["poll_interval_minutes"]) or "5")
        s.since_days = int(await get_setting(db, _SETTINGS_KEYS["since_days"]) or "7")
    except ValueError:
        pass
    return s


@router.get("/settings", response_model=ShopeeSettingsResponse)
async def get_shopee_settings(
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_READ),
):
    s = await load_shopee_settings(db)
    return ShopeeSettingsResponse(
        enabled=s.enabled,
        imap_host=s.imap_host,
        imap_user=s.imap_user,
        password_set=bool(s.imap_password),
        poll_interval_minutes=s.poll_interval_minutes,
        since_days=s.since_days,
    )


@router.put("/settings", response_model=ShopeeSettingsResponse)
async def save_shopee_settings(
    body: ShopeeSettings,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    await set_setting(db, _SETTINGS_KEYS["enabled"], "true" if body.enabled else "false")
    await set_setting(db, _SETTINGS_KEYS["imap_host"], body.imap_host.strip())
    await set_setting(db, _SETTINGS_KEYS["imap_user"], body.imap_user.strip())
    if body.imap_password:  # empty = keep the stored one
        value = mfa_encrypt(body.imap_password) if is_encryption_active() else body.imap_password
        await set_setting(db, _SETTINGS_KEYS["imap_password"], value)
    await set_setting(db, _SETTINGS_KEYS["poll_interval_minutes"], str(body.poll_interval_minutes))
    await set_setting(db, _SETTINGS_KEYS["since_days"], str(body.since_days))
    return await get_shopee_settings(db=db, current_user=current_user)


@router.post("/sync", response_model=ShopeeSyncResult)
async def sync_now(
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    """Poll the inbox immediately (also used as the settings 'test' button)."""
    s = await load_shopee_settings(db)
    if not s.imap_user or not s.imap_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="IMAP username and app password must be configured first",
        )
    try:
        parsed = await asyncio.to_thread(fetch_shopee_emails, s.imap_host, s.imap_user, s.imap_password, s.since_days)
    except Exception as e:
        _logger.warning("Shopee manual sync failed: %s", e)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"IMAP fetch failed: {e}")

    counters = await sync_orders(db, parsed)
    return ShopeeSyncResult(**counters, emails_scanned=len(parsed))


@router.get("/orders", response_model=list[ShopeeOrderResponse])
async def list_orders(
    status_filter: str | None = None,
    limit: int = 200,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = select(ShopeeOrder).order_by(desc(ShopeeOrder.created_at)).limit(min(limit, 1000))
    if status_filter:
        query = query.where(ShopeeOrder.status == status_filter)
    result = await db.execute(query)
    orders = result.scalars().all()

    # Flag items whose mapping is a "no print needed" one (no print source),
    # and items on color-from-variation mappings whose variation matches no
    # known color alias (queued via fallback color, or held if none).
    noprint_ids = set(
        (
            await db.execute(
                select(ShopeeProductMapping.id).where(
                    ShopeeProductMapping.library_file_id.is_(None),
                    ShopeeProductMapping.archive_id.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    cfv_ids = set(
        (
            await db.execute(
                select(ShopeeProductMapping.id).where(ShopeeProductMapping.color_from_variation == True)  # noqa: E712
            )
        )
        .scalars()
        .all()
    )
    aliases = list((await db.execute(select(ShopeeColorAlias))).scalars().all()) if cfv_ids else []
    out = []
    for order in orders:
        resp = ShopeeOrderResponse.model_validate(order)
        for item in resp.items:
            item.no_print = item.mapping_id in noprint_ids
            if item.mapping_id in cfv_ids:
                variation_lower = (item.variation or "").lower()
                item.color_unresolved = not any(a.alias.lower() in variation_lower for a in aliases)
        out.append(resp)
    return out


@router.post("/orders/{order_id}/queue")
async def queue_order(
    order_id: int,
    force: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Run mapping-based auto-queue for this order's not-yet-queued items.

    ``force=true`` re-queues items that already queued once (e.g. after the
    user cancelled the original jobs in the print queue).
    """
    order = (await db.execute(select(ShopeeOrder).where(ShopeeOrder.id == order_id))).scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    queued = await queue_order_now(db, order, force=force)
    return {"queued": queued, "status": order.status}


@router.patch("/orders/{order_id}", response_model=ShopeeOrderResponse)
async def update_order(
    order_id: int,
    body: ShopeeOrderUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    order = (await db.execute(select(ShopeeOrder).where(ShopeeOrder.id == order_id))).scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    if body.status is not None:
        order.status = body.status
    if body.notes is not None:
        order.notes = body.notes
    await db.commit()
    await db.refresh(order)
    return order


@router.get("/mappings", response_model=list[ShopeeMappingResponse])
async def list_mappings(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    result = await db.execute(
        select(ShopeeProductMapping, LibraryFile.filename, PrintArchive.filename)
        .outerjoin(LibraryFile, LibraryFile.id == ShopeeProductMapping.library_file_id)
        .outerjoin(PrintArchive, PrintArchive.id == ShopeeProductMapping.archive_id)
        .order_by(ShopeeProductMapping.id)
    )
    out = []
    for mapping, lib_name, archive_name in result.all():
        resp = ShopeeMappingResponse.model_validate(mapping)
        resp.source_name = lib_name or archive_name
        out.append(resp)
    return out


@router.post("/mappings", response_model=ShopeeMappingResponse)
async def create_mapping(
    body: ShopeeMappingCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    if body.library_file_id is not None and body.archive_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Set at most one of library_file_id or archive_id (neither = no print needed)",
        )

    if body.target_printer_id is not None:
        printer = (
            await db.execute(select(Printer).where(Printer.id == body.target_printer_id))
        ).scalar_one_or_none()
        if printer is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Target printer not found")
        # A direct-printer job must not retain a fallback model target.
        body.target_model = None

    if body.auto_start and not (body.target_printer_id or body.target_model):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="auto_start requires a target printer or printer model",
        )

    if body.color_from_variation and not body.filament_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="color_from_variation requires a filament type",
        )

    # No print source = "no print needed" mapping: it only annotates the
    # order, so drop the queue-only knobs that make no sense without a job.
    if body.library_file_id is None and body.archive_id is None:
        source = None
        body.auto_queue = False
        body.auto_start = False
        body.filament_type = None
        body.filament_color = None
        body.filament_color_name = None
        body.color_from_variation = False
        body.target_printer_id = None
        body.target_model = None
    elif body.library_file_id is not None:
        source = (
            await db.execute(select(LibraryFile).where(LibraryFile.id == body.library_file_id))
        ).scalar_one_or_none()
        if source is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Print source not found")
    else:
        source = (await db.execute(select(PrintArchive).where(PrintArchive.id == body.archive_id))).scalar_one_or_none()
        if source is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Print source not found")

    mapping = ShopeeProductMapping(**body.model_dump())
    db.add(mapping)
    await db.flush()

    # Retro-annotate already-synced orders that are still "new": tag matching
    # unmapped items with this mapping. No print jobs are queued retroactively
    # — but when every line of an order is covered by no-print mappings the
    # order flips to "stock", dropping it out of the to-print bucket.
    noprint_ids = set(
        (
            await db.execute(
                select(ShopeeProductMapping.id).where(
                    ShopeeProductMapping.library_file_id.is_(None),
                    ShopeeProductMapping.archive_id.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    new_orders = (await db.execute(select(ShopeeOrder).where(ShopeeOrder.status == "new"))).scalars().all()
    for order in new_orders:
        for item in order.items:
            if (
                item.mapping_id is None
                and body.match_name.lower() in item.name.lower()
                and (not body.match_variation or body.match_variation.lower() in (item.variation or "").lower())
            ):
                item.mapping_id = mapping.id
        if order.items and all(it.mapping_id in noprint_ids for it in order.items):
            order.status = "stock"

    await db.commit()
    await db.refresh(mapping)
    resp = ShopeeMappingResponse.model_validate(mapping)
    resp.source_name = source.filename if source is not None else None
    return resp


@router.put("/mappings/{mapping_id}", response_model=ShopeeMappingResponse)
async def update_mapping(
    mapping_id: int,
    body: ShopeeMappingCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    mapping = (
        await db.execute(select(ShopeeProductMapping).where(ShopeeProductMapping.id == mapping_id))
    ).scalar_one_or_none()
    if mapping is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mapping not found")

    if body.library_file_id is not None and body.archive_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Set at most one of library_file_id or archive_id (neither = no print needed)",
        )
    if body.target_printer_id is not None:
        printer = (
            await db.execute(select(Printer).where(Printer.id == body.target_printer_id))
        ).scalar_one_or_none()
        if printer is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Target printer not found")
        body.target_model = None

    if body.auto_start and not (body.target_printer_id or body.target_model):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="auto_start requires a target printer or printer model",
        )
    if body.color_from_variation and not body.filament_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="color_from_variation requires a filament type",
        )

    if body.library_file_id is None and body.archive_id is None:
        source = None
        body.auto_queue = False
        body.auto_start = False
        body.filament_type = None
        body.filament_color = None
        body.filament_color_name = None
        body.color_from_variation = False
        body.target_printer_id = None
        body.target_model = None
    elif body.library_file_id is not None:
        source = (
            await db.execute(select(LibraryFile).where(LibraryFile.id == body.library_file_id))
        ).scalar_one_or_none()
        if source is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Print source not found")
    else:
        source = (await db.execute(select(PrintArchive).where(PrintArchive.id == body.archive_id))).scalar_one_or_none()
        if source is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Print source not found")

    for field, value in body.model_dump().items():
        setattr(mapping, field, value)
    await db.commit()
    await db.refresh(mapping)
    resp = ShopeeMappingResponse.model_validate(mapping)
    resp.source_name = source.filename if source is not None else None
    return resp


@router.delete("/mappings/{mapping_id}")
async def delete_mapping(
    mapping_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    result = await db.execute(delete(ShopeeProductMapping).where(ShopeeProductMapping.id == mapping_id))
    await db.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mapping not found")
    return {"message": "Mapping deleted"}


@router.get("/color-aliases", response_model=list[ShopeeColorAliasResponse])
async def list_color_aliases(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    result = await db.execute(select(ShopeeColorAlias).order_by(ShopeeColorAlias.id))
    return result.scalars().all()


@router.post("/color-aliases", response_model=ShopeeColorAliasResponse)
async def create_color_alias(
    body: ShopeeColorAliasCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    existing = (
        await db.execute(select(ShopeeColorAlias).where(func.lower(ShopeeColorAlias.alias) == body.alias.lower()))
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"An alias '{existing.alias}' already exists",
        )
    alias = ShopeeColorAlias(alias=body.alias.strip(), color=body.color, color_name=body.color_name)
    db.add(alias)
    await db.commit()
    await db.refresh(alias)
    return alias


@router.delete("/color-aliases/{alias_id}")
async def delete_color_alias(
    alias_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = RequirePermissionIfAuthEnabled(Permission.SETTINGS_UPDATE),
):
    result = await db.execute(delete(ShopeeColorAlias).where(ShopeeColorAlias.id == alias_id))
    await db.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alias not found")
    return {"message": "Alias deleted"}

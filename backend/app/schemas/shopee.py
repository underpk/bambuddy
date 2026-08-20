"""Pydantic schemas for the Shopee orders module."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class ShopeeOrderItemResponse(BaseModel):
    id: int
    name: str
    variation: str | None
    quantity: int
    price: float | None
    queued_count: int
    mapping_id: int | None
    # True when the matched mapping has no print source ("no print needed")
    no_print: bool = False
    # True when the mapping resolves color from the variation but no alias
    # matched this item's variation. If queued_count > 0 the mapping's
    # fallback color was used; if 0 there was no fallback and the item is
    # held for manual review — add the alias and queue by hand.
    color_unresolved: bool = False

    class Config:
        from_attributes = True


class ShopeeOrderResponse(BaseModel):
    id: int
    order_sn: str
    buyer_username: str | None
    order_date: datetime | None
    deliver_by_raw: str | None
    deliver_by: datetime | None
    subtotal: float | None
    shipping_fee: float | None
    total: float | None
    status: str
    seller_center_url: str | None
    notes: str | None
    created_at: datetime
    items: list[ShopeeOrderItemResponse]

    class Config:
        from_attributes = True


class ShopeeOrderUpdate(BaseModel):
    status: str | None = Field(default=None, pattern="^(new|queued|stock|manual|cancel_requested|shipped|done)$")
    notes: str | None = None


class ShopeeMappingCreate(BaseModel):
    match_name: str = Field(min_length=1, max_length=255)
    match_variation: str | None = Field(default=None, max_length=255)
    # At most one of the two print sources may be set; both None = a
    # "no print needed" mapping (stocked item — annotates, queues nothing)
    library_file_id: int | None = None
    archive_id: int | None = None
    copies_per_unit: int = Field(default=1, ge=1, le=50)
    auto_queue: bool = True
    # Filament requirement for scheduler assignment (both or neither of
    # type+color make sense; color alone is ignored)
    filament_type: str | None = Field(default=None, max_length=20)
    filament_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    filament_color_name: str | None = Field(default=None, max_length=50)
    # Resolve color per order from the variation via color aliases; requires
    # filament_type. filament_color then acts as the fallback when no alias
    # matches (none set = hold the item unqueued instead).
    color_from_variation: bool = False
    # Exact printer takes precedence over model-based assignment; one target
    # is required when auto_start is true.
    target_printer_id: int | None = Field(default=None, ge=1)
    target_model: str | None = Field(default=None, max_length=50)
    auto_start: bool = False


class ShopeeMappingResponse(ShopeeMappingCreate):
    id: int
    created_at: datetime
    # Display name of whichever source the mapping points at
    source_name: str | None = None

    class Config:
        from_attributes = True


class ShopeeColorAliasCreate(BaseModel):
    # Case-insensitive substring matched against the item variation
    alias: str = Field(min_length=1, max_length=100)
    # Exact AMS tray color — force_color_match compares normalized hex
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    color_name: str | None = Field(default=None, max_length=50)


class ShopeeColorAliasResponse(ShopeeColorAliasCreate):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class ShopeeSettings(BaseModel):
    enabled: bool = False
    imap_host: str = "imap.gmail.com"
    imap_user: str = ""
    # Write-only: never echoed back; empty string on update = keep existing
    imap_password: str = ""
    poll_interval_minutes: int = Field(default=5, ge=1, le=1440)
    since_days: int = Field(default=7, ge=1, le=60)


class ShopeeSettingsResponse(BaseModel):
    enabled: bool
    imap_host: str
    imap_user: str
    password_set: bool
    poll_interval_minutes: int
    since_days: int


class ShopeeSyncResult(BaseModel):
    new_orders: int
    cancellations: int
    print_jobs_queued: int
    emails_scanned: int

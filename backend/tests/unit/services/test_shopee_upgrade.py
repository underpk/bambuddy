"""Verify custom order routing against the upgraded queue schema without devices."""
import json
from unittest.mock import patch
import pytest
from sqlalchemy import select
from backend.app.models.library import LibraryFile
from backend.app.models.print_queue import PrintQueueItem
from backend.app.models.shopee import ShopeeOrder, ShopeeProductMapping, ShopeeColorAlias
from backend.app.services.shopee_service import ParsedOrder, ParsedOrderItem, sync_orders, queue_order_now, _pick_mapping

pytestmark = pytest.mark.asyncio

async def prepare(db, printer_factory, **options):
    printer = await printer_factory(model="X2D")
    file = LibraryFile(filename="sample.3mf", file_path="/tmp/sample.3mf", file_type="3mf", file_size=10)
    db.add(file)
    await db.flush()
    fields = dict(match_name="test part", library_file_id=file.id, target_printer_id=printer.id,
                  target_model="H2D", copies_per_unit=2, auto_start=False, filament_type="PLA",
                  color_from_variation=True)
    fields.update(options)
    mapping = ShopeeProductMapping(**fields)
    db.add_all([mapping, ShopeeColorAlias(alias="black",color="#000000",color_name="Black")])
    await db.commit()
    return mapping, printer

def order(variation="Black"):
    return ParsedOrder(order_sn="UPGRADE-TEST-001",kind="ship",
                       items=[ParsedOrderItem(name="Test Part",variation=variation,quantity=2,price=10)])

async def jobs(db):
    return list((await db.execute(select(PrintQueueItem).order_by(PrintQueueItem.position))).scalars())

async def test_exact_printer_color_quantity_and_duplicate_poll(db_session,printer_factory):
    mapping, printer = await prepare(db_session,printer_factory)
    result = await sync_orders(db_session,[order()])
    assert result["print_jobs_queued"] == 4
    rows = await jobs(db_session)
    assert len(rows) == 4
    assert all(r.printer_id == printer.id and r.target_model is None and r.manual_start for r in rows)
    assert all(json.loads(r.filament_overrides)[0]["color"] == "#000000" for r in rows)
    assert all(json.loads(r.required_filament_types) == ["PLA"] for r in rows)
    repeated = await sync_orders(db_session,[order()])
    assert repeated["new_orders"] == 0
    assert len(await jobs(db_session)) == 4

async def test_unknown_color_is_held(db_session,printer_factory):
    await prepare(db_session,printer_factory)
    result = await sync_orders(db_session,[order("Unmapped Color")])
    assert result["print_jobs_queued"] == 0
    assert not await jobs(db_session)

async def test_stock_mapping_never_queues(db_session,printer_factory):
    await prepare(db_session,printer_factory,library_file_id=None,archive_id=None)
    result = await sync_orders(db_session,[order()])
    assert result["print_jobs_queued"] == 0
    saved = (await db_session.execute(select(ShopeeOrder))).scalar_one()
    assert saved.status == "stock"

async def test_requeue_requires_explicit_force(db_session,printer_factory):
    await prepare(db_session,printer_factory)
    await sync_orders(db_session,[order()])
    saved = (await db_session.execute(select(ShopeeOrder))).scalar_one()
    assert await queue_order_now(db_session,saved) == 0
    assert await queue_order_now(db_session,saved,force=True) == 4
    assert len(await jobs(db_session)) == 8

async def test_alternative_mapping_uses_upgraded_scheduler_contract(db_session,printer_factory):
    first, _ = await prepare(db_session,printer_factory,target_printer_id=None,target_model="H2D")
    second = ShopeeProductMapping(match_name="test part",library_file_id=first.library_file_id,
                                  target_model="X2D",auto_queue=True)
    db_session.add(second)
    await db_session.flush()
    with patch("backend.app.services.print_scheduler.scheduler._find_idle_printer_for_model",
               autospec=True, side_effect=[(None,"offline"),(5,None)]) as lookup:
        aliases = list((await db_session.execute(select(ShopeeColorAlias))).scalars())
        assert await _pick_mapping(db_session,[first,second],"black",aliases) is second
        assert lookup.call_count == 2

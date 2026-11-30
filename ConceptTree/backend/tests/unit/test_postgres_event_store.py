from __future__ import annotations

import pytest
from nextloop.testing import check_event_store

from services.agent_runtime.postgres_store import PostgresEventStore


@pytest.mark.asyncio
async def test_postgres_event_store_passes_nextloop_contract(db):
    store = PostgresEventStore()

    def corrupt_schema(session_id):
        with db.cursor() as cursor:
            cursor.execute(
                "UPDATE agent_events SET schema_version='unsupported' "
                "WHERE session_id=%s",
                (session_id,),
            )
        db.commit()

    await check_event_store(store, corrupt_schema=corrupt_schema)


@pytest.mark.asyncio
async def test_concurrent_writer_attachments_receive_unique_epochs(db):
    import asyncio

    store = PostgresEventStore()
    sessions = ["concurrent-session"] * 4

    epochs = await asyncio.gather(*(store.attach_writer(session) for session in sessions))

    assert sorted(epoch for epoch, _, _ in epochs) == [1, 2, 3, 4]

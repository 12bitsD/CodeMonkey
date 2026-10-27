import asyncio

import pytest
from fastapi import HTTPException

from utils.auth import get_current_admin_id


class FakeResult:
    def __init__(self, row):
        self.row = row

    def fetchone(self):
        return self.row


class FakeDb:
    def __init__(self, role):
        self.role = role

    def execute(self, _query, _params):
        return FakeResult({"role": self.role} if self.role else None)


def test_admin_dependency_accepts_database_admin():
    assert asyncio.run(get_current_admin_id("u_admin", FakeDb("admin"))) == "u_admin"


def test_admin_dependency_rejects_regular_user():
    with pytest.raises(HTTPException) as error:
        asyncio.run(get_current_admin_id("u_user", FakeDb("user")))
    assert error.value.status_code == 403


def test_admin_dependency_rejects_missing_user():
    with pytest.raises(HTTPException) as error:
        asyncio.run(get_current_admin_id("u_missing", FakeDb(None)))
    assert error.value.status_code == 403

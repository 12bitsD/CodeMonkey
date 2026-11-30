import pytest


@pytest.mark.parametrize("resource", ["plans", "nodes", "notes", "activity"])
def test_admin_content_requires_auth(client, resource):
    response = client.get(f"/api/admin/{resource}")
    assert response.status_code == 401


@pytest.mark.parametrize("resource", ["plans", "nodes", "notes", "activity"])
def test_admin_content_rejects_regular_user(client, auth_headers_a, resource):
    response = client.get(f"/api/admin/{resource}", headers=auth_headers_a)
    assert response.status_code == 403


@pytest.mark.parametrize("resource", ["plans", "nodes", "notes", "activity"])
def test_admin_content_returns_paginated_data(client, db, auth_headers_a, resource):
    with db.cursor() as cursor:
        cursor.execute("UPDATE users SET role = 'admin' WHERE id = 'u_a'")
    db.commit()
    response = client.get(f"/api/admin/{resource}?page=1&pageSize=20", headers=auth_headers_a)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    assert body["data"]["items"] == []
    assert body["data"]["pagination"] == {"page": 1, "pageSize": 20, "total": 0, "totalPages": 0}

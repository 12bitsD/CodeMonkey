import pytest


@pytest.fixture
def plan_id(client, auth_headers_a) -> str:
    plan_data = {
        "title": "可归档计划",
        "originalInput": "input",
        "nodes": [
            {
                "id": "arch_n1",
                "name": "节点",
                "status": "unlearned",
                "x": 0,
                "y": 0,
                "why": "",
                "what": [],
                "mastery": [],
                "prompt": "",
                "resources": [],
                "isTarget": True,
                "domain": "编程",
            }
        ],
        "edges": [],
        "targetNodeId": "arch_n1",
    }
    create = client.post("/api/plans", json=plan_data, headers=auth_headers_a)
    return create.json()["data"]["id"]


def test_archive_restore_requires_auth(client):
    resp = client.put("/api/plans/p_any/archive")
    assert resp.status_code == 401

    resp = client.put("/api/plans/p_any/restore")
    assert resp.status_code == 401


def test_archive_restore_flow(client, auth_headers_a, plan_id):
    archived = client.put(
        f"/api/plans/{plan_id}/archive",
        headers=auth_headers_a,
    )
    assert archived.status_code == 200
    assert archived.json()["success"] is True

    restored = client.put(
        f"/api/plans/{plan_id}/restore",
        headers=auth_headers_a,
    )
    assert restored.status_code == 200
    assert restored.json()["success"] is True


def test_archive_plan_already_archived(client, auth_headers_a, plan_id):
    client.put(f"/api/plans/{plan_id}/archive", headers=auth_headers_a)

    resp = client.put(f"/api/plans/{plan_id}/archive", headers=auth_headers_a)
    assert resp.status_code == 400


def test_restore_plan_already_active(client, auth_headers_a, plan_id):
    resp = client.put(f"/api/plans/{plan_id}/restore", headers=auth_headers_a)
    assert resp.status_code == 400


def test_archive_plan_not_found(client, auth_headers_a):
    resp = client.put("/api/plans/nonexistent/archive", headers=auth_headers_a)
    assert resp.status_code == 404


def test_restore_plan_not_found(client, auth_headers_a):
    resp = client.put("/api/plans/nonexistent/restore", headers=auth_headers_a)
    assert resp.status_code == 404


def test_archive_plan_forbidden_other_user(client, auth_headers_b, plan_id):
    resp = client.put(f"/api/plans/{plan_id}/archive", headers=auth_headers_b)
    assert resp.status_code == 403


def test_restore_plan_forbidden_other_user(
    client, auth_headers_a, auth_headers_b, plan_id
):
    client.put(f"/api/plans/{plan_id}/archive", headers=auth_headers_a)

    resp = client.put(f"/api/plans/{plan_id}/restore", headers=auth_headers_b)
    assert resp.status_code == 403

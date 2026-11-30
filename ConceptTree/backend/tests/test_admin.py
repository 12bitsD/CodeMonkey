def make_admin(db, user_id="u_a"):
    with db.cursor() as cursor:
        cursor.execute("UPDATE users SET role = 'admin' WHERE id = %s", (user_id,))
    db.commit()


def test_admin_overview_requires_auth(client):
    response = client.get("/api/admin/overview")
    assert response.status_code == 401


def test_admin_overview_rejects_regular_user(client, auth_headers_a):
    response = client.get("/api/admin/overview", headers=auth_headers_a)
    assert response.status_code == 403
    assert response.json()["success"] is False


def test_admin_overview_returns_cross_user_stats(client, db, auth_headers_a):
    make_admin(db)
    response = client.get("/api/admin/overview?days=7", headers=auth_headers_a)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    assert body["data"]["summary"]["totalUsers"] == 2
    assert body["data"]["summary"]["adminUsers"] == 1
    assert {
        "completedPlans", "pausedPlans", "archivedPlans", "totalSessions",
        "todaySessions", "weeklySessions", "weeklyNewUsers", "weeklyNewNotes",
    } <= body["data"]["summary"].keys()
    assert len(body["data"]["trend"]) == 7
    assert body["data"]["distribution"] == []


def test_admin_users_supports_pagination_and_parameterized_search(client, db, auth_headers_a):
    make_admin(db)
    response = client.get(
        "/api/admin/users?query=a%40example.com&page=1&pageSize=1",
        headers=auth_headers_a,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["data"]["pagination"] == {"page": 1, "pageSize": 1, "total": 1, "totalPages": 1}
    assert body["data"]["items"][0]["email"] == "a@example.com"
    assert body["data"]["items"][0]["role"] == "admin"


def test_admin_users_rejects_regular_user(client, auth_headers_a):
    response = client.get("/api/admin/users", headers=auth_headers_a)
    assert response.status_code == 403

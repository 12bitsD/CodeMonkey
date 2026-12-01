from __future__ import annotations


def test_forgot_password_is_uniform_and_only_emails_existing_users(client, monkeypatch):
    sent = []
    monkeypatch.setattr(
        "routers.auth.send_password_reset_email",
        lambda email, reset_url: sent.append((email, reset_url)),
        raising=False,
    )

    existing = client.post(
        "/api/auth/forgot-password",
        json={"email": "a@example.com"},
    )
    missing = client.post(
        "/api/auth/forgot-password",
        json={"email": "missing@example.com"},
    )

    assert existing.status_code == 200
    assert missing.status_code == 200
    assert existing.json() == missing.json()
    assert [email for email, _ in sent] == ["a@example.com"]


def test_password_reset_rotates_credentials_sessions_and_consumes_token(client, db, monkeypatch):
    from utils.auth import create_access_token
    from utils.password import hash_password

    with db.cursor() as cursor:
        cursor.execute(
            "UPDATE users SET password_hash = %s WHERE id = 'u_a'",
            (hash_password("OldPass123"),),
        )
    db.commit()
    old_token = create_access_token({"sub": "u_a", "sv": 0})
    old_headers = {"Authorization": f"Bearer {old_token}"}
    assert client.get("/api/user/profile", headers=old_headers).status_code == 200

    sent = []
    monkeypatch.setattr(
        "routers.auth.send_password_reset_email",
        lambda email, reset_url: sent.append(reset_url),
        raising=False,
    )
    monkeypatch.setattr(
        "routers.auth.send_password_changed_email",
        lambda email: None,
        raising=False,
    )
    response = client.post(
        "/api/auth/forgot-password",
        json={"email": "a@example.com"},
    )
    assert response.status_code == 200
    token = sent[0].split("#token=", 1)[1]

    reset = client.post(
        "/api/auth/reset-password",
        json={
            "token": token,
            "new_password": "NewPass123",
            "confirm_password": "NewPass123",
        },
    )
    assert reset.status_code == 200
    assert client.get("/api/user/profile", headers=old_headers).status_code == 401
    assert client.post(
        "/api/auth/login",
        json={"email": "a@example.com", "password": "OldPass123"},
    ).status_code == 401
    assert client.post(
        "/api/auth/login",
        json={"email": "a@example.com", "password": "NewPass123"},
    ).status_code == 200
    assert client.post(
        "/api/auth/reset-password",
        json={
            "token": token,
            "new_password": "AnotherPass123",
            "confirm_password": "AnotherPass123",
        },
    ).status_code == 400


def test_expired_reset_token_cannot_change_password(client, db, monkeypatch):
    from utils.password import hash_password

    with db.cursor() as cursor:
        cursor.execute(
            "UPDATE users SET password_hash = %s WHERE id = 'u_a'",
            (hash_password("OldPass123"),),
        )
    db.commit()
    sent = []
    monkeypatch.setattr(
        "routers.auth.send_password_reset_email",
        lambda email, reset_url: sent.append(reset_url),
        raising=False,
    )
    client.post("/api/auth/forgot-password", json={"email": "a@example.com"})
    token = sent[0].split("#token=", 1)[1]
    with db.cursor() as cursor:
        cursor.execute("UPDATE password_reset_tokens SET expires_at=NOW() - INTERVAL '1 minute'")
    db.commit()

    response = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": "NewPass123", "confirm_password": "NewPass123"},
    )
    assert response.status_code == 400
    assert client.post(
        "/api/auth/login",
        json={"email": "a@example.com", "password": "OldPass123"},
    ).status_code == 200

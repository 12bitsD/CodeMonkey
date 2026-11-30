from __future__ import annotations

import hashlib
import secrets
from uuid import uuid4

from config import settings
from utils.password import hash_password


def request_password_reset(db, email: str, client_ip: str) -> str | None:
    user = db.execute(
        "SELECT id FROM users WHERE email = ?",
        (email.strip().lower(),),
    ).fetchone()
    if not user:
        return None

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    db.execute(
        "DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '7 days'"
    )
    db.execute(
        "UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
        (user["id"],),
    )
    db.execute(
        """INSERT INTO password_reset_tokens
           (id, user_id, token_hash, expires_at, requested_ip)
           VALUES (?, ?, ?, NOW() + INTERVAL '30 minutes', ?)""",
        (f"pr_{uuid4().hex}", user["id"], token_hash, client_ip),
    )
    db.commit()
    base_url = settings.PASSWORD_RESET_BASE_URL.rstrip("/")
    return f"{base_url}#token={token}"


def reset_password(db, token: str, new_password: str) -> str | None:
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    row = db.execute(
        """SELECT pr.id, pr.user_id, u.email
           FROM password_reset_tokens pr JOIN users u ON u.id = pr.user_id
           WHERE pr.token_hash=? AND pr.used_at IS NULL AND pr.expires_at > NOW()
           FOR UPDATE OF pr""",
        (token_hash,),
    ).fetchone()
    if not row:
        return None

    db.execute(
        "UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
        (row["user_id"],),
    )
    db.execute(
        """UPDATE users SET password_hash=?,
           session_version=session_version+1 WHERE id=?""",
        (hash_password(new_password), row["user_id"]),
    )
    db.commit()
    return row["email"]

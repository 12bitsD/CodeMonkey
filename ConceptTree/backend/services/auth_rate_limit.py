from __future__ import annotations

import hashlib

from fastapi import HTTPException


def _key(action: str, scope: str, identity: str) -> str:
    normalized = identity.strip().lower()
    return hashlib.sha256(f"{action}:{scope}:{normalized}".encode("utf-8")).hexdigest()


def _raise_if_blocked(db, action: str, scope: str, identity: str) -> None:
    row = db.execute(
        f"SELECT blocked_until FROM auth_rate_limits "
        f"WHERE key=? AND blocked_until > NOW()",
        (_key(action, scope, identity),),
    ).fetchone()
    if row:
        retry_after = db.execute("SELECT EXTRACT(EPOCH FROM (blocked_until - NOW())) AS seconds FROM auth_rate_limits WHERE key=?", (_key(action, scope, identity),)).fetchone()["seconds"]
        _raise_rate_limited(retry_after)


def _raise_rate_limited(retry_after: float) -> None:
    seconds = max(1, int(float(retry_after) + 0.999))
    raise HTTPException(
        status_code=429,
        detail={
            "code": "RATE_LIMITED",
            "message": "尝试次数过多，请稍后再试",
            "retryAfter": seconds,
        },
        headers={"Retry-After": str(seconds)},
    )


def _record(db, action: str, scope: str, identity: str, *, limit: int, window_minutes: int, block_minutes: int) -> float | None:
    key = _key(action, scope, identity)
    row = db.execute(
        """INSERT INTO auth_rate_limits
           (key, failure_count, window_started_at, blocked_until, updated_at)
           VALUES (?, 1, NOW(), NULL, NOW())
           ON CONFLICT (key) DO UPDATE SET
             failure_count = CASE
               WHEN auth_rate_limits.window_started_at >= NOW() - (? * INTERVAL '1 minute')
               THEN auth_rate_limits.failure_count + 1 ELSE 1 END,
             window_started_at = CASE
               WHEN auth_rate_limits.window_started_at >= NOW() - (? * INTERVAL '1 minute')
               THEN auth_rate_limits.window_started_at ELSE NOW() END,
             updated_at = NOW()
           RETURNING failure_count""",
        (key, window_minutes, window_minutes),
    ).fetchone()
    count = row["failure_count"]
    if count < limit:
        db.commit()
        return None
    multiplier = min(4, 1 + (count - limit) // limit)
    duration = block_minutes * multiplier
    db.execute(
        "UPDATE auth_rate_limits SET blocked_until=NOW() + (? * INTERVAL '1 minute'), updated_at=NOW() WHERE key=?",
        (duration, key),
    )
    db.commit()
    return duration * 60


def check_login(db, email: str, client_ip: str) -> None:
    _raise_if_blocked(db, "login", "ip", client_ip)
    _raise_if_blocked(db, "login", "account", f"{client_ip}:{email}")


def record_login_failure(db, email: str, client_ip: str) -> None:
    account_retry = _record(
        db, "login", "account", f"{client_ip}:{email}",
        limit=5, window_minutes=15, block_minutes=15,
    )
    ip_retry = _record(
        db, "login", "ip", client_ip,
        limit=30, window_minutes=15, block_minutes=30,
    )
    retry = max(value for value in (account_retry, ip_retry, 0) if value is not None)
    if retry:
        _raise_rate_limited(retry)


def clear_login_failures(db, email: str, client_ip: str) -> None:
    db.execute(
        "DELETE FROM auth_rate_limits WHERE key=?",
        (_key("login", "account", f"{client_ip}:{email}"),),
    )
    db.commit()


def check_and_record_register(db, client_ip: str) -> None:
    _raise_if_blocked(db, "register", "ip", client_ip)
    retry = _record(
        db, "register", "ip", client_ip,
        limit=5, window_minutes=15, block_minutes=15,
    )
    if retry:
        _raise_rate_limited(retry)


def check_and_record_forgot(db, email: str, client_ip: str) -> None:
    _raise_if_blocked(db, "forgot", "account", email)
    _raise_if_blocked(db, "forgot", "ip", client_ip)
    account_retry = _record(
        db, "forgot", "account", email,
        limit=3, window_minutes=60, block_minutes=60,
    )
    ip_retry = _record(
        db, "forgot", "ip", client_ip,
        limit=10, window_minutes=60, block_minutes=60,
    )
    retry = max(value for value in (account_retry, ip_retry, 0) if value is not None)
    if retry:
        _raise_rate_limited(retry)


def check_and_record_reset(db, client_ip: str) -> None:
    _raise_if_blocked(db, "reset", "ip", client_ip)
    retry = _record(
        db, "reset", "ip", client_ip,
        limit=5, window_minutes=15, block_minutes=15,
    )
    if retry:
        _raise_rate_limited(retry)

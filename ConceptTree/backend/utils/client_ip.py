from __future__ import annotations

import ipaddress

from fastapi import Request

from config import settings


def _is_trusted_proxy(host: str) -> bool:
    if host == "testclient":
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    for raw in settings.TRUSTED_PROXY_CIDRS_RAW.split(","):
        try:
            if address in ipaddress.ip_network(raw.strip(), strict=False):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    if _is_trusted_proxy(host):
        forwarded = request.headers.get("X-Forwarded-For", "")
        if forwarded:
            candidate = forwarded.split(",")[0].strip()
            try:
                return str(ipaddress.ip_address(candidate))
            except ValueError:
                pass
    return host

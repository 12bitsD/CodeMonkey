"""Shared slowapi rate limiter instance — import this everywhere."""

import io
import os

import starlette.config
from slowapi import Limiter
from slowapi.util import get_remote_address


def _utf8_read_file(self, file_name, _encoding="utf-8"):
    """Read .env as UTF-8 on all platforms (Windows defaults to GBK)."""
    file_values: dict[str, str] = {}
    if not file_name or not os.path.isfile(file_name):
        return file_values
    with io.open(file_name, encoding="utf-8") as f:
        for line in f.readlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            file_values[k.strip()] = v.strip().strip('"').strip("'")
    return file_values


starlette.config.Config._read_file = _utf8_read_file

# bits:allow(BCS011): slowapi 要求模块级共享 Limiter 实例供装饰器与中间件使用
limiter = Limiter(key_func=get_remote_address, storage_uri="memory://")

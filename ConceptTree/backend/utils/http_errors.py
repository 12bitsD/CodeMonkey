"""FastAPI exception carrying the canonical {success, error} envelope."""

from __future__ import annotations

from fastapi import HTTPException

from utils.errors import ErrorCode


class ApiException(HTTPException):
    def __init__(
        self, *, status_code: int, code: ErrorCode | str, message: str
    ) -> None:
        code_value = code.value if isinstance(code, ErrorCode) else code
        super().__init__(
            status_code=status_code,
            detail={
                "success": False,
                "error": {"code": code_value, "message": message},
            },
        )
        self.code = code_value
        self.message = message

from __future__ import annotations


class AppError(Exception):
    """Error surfaced as {"error": {"code", "message"}} to the UI."""

    def __init__(self, message: str, *, status: int = 400, code: str = "bad_request") -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


def bad_request(message: str, code: str = "bad_request") -> AppError:
    return AppError(message, status=400, code=code)


def not_found(message: str = "Fichier introuvable", code: str = "not_found") -> AppError:
    return AppError(message, status=404, code=code)


def unprocessable(message: str, code: str = "conversion_failed") -> AppError:
    return AppError(message, status=422, code=code)


def as_app_error(error: BaseException) -> AppError:
    if isinstance(error, AppError):
        return error
    return AppError(str(error), status=500, code="internal_error")

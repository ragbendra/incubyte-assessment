import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class ApiError(Exception):
    """HTTP-layer error. Services raise DomainError subclasses instead."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message


class DomainError(Exception):
    """Business-rule failure. It knows nothing about HTTP; handlers map it."""

    status_code = 500
    code = "INTERNAL"
    message = "An unexpected error occurred"
    fields: list[dict[str, Any]] | None = None


class EmailTakenError(DomainError):
    status_code = 409
    code = "EMAIL_TAKEN"
    message = "Email is already registered"


class InvalidCredentialsError(DomainError):
    status_code = 401
    code = "INVALID_CREDENTIALS"
    message = "Invalid email or password"


class UnauthenticatedError(DomainError):
    status_code = 401
    code = "UNAUTHENTICATED"
    message = "Authentication is required"


class ForbiddenError(DomainError):
    status_code = 403
    code = "FORBIDDEN"
    message = "Admin access is required"


class EventCodeTakenError(DomainError):
    status_code = 409
    code = "EVENT_CODE_TAKEN"
    message = "Event code is already in use"


class NotFoundError(DomainError):
    status_code = 404
    code = "NOT_FOUND"
    message = "Resource not found"


class EventStartedError(DomainError):
    status_code = 409
    code = "EVENT_STARTED"
    message = "Event has already started"


class HasBookingsError(DomainError):
    status_code = 409
    code = "HAS_BOOKINGS"
    message = "Event has bookings"


class InsufficientSeatsError(DomainError):
    status_code = 409
    code = "INSUFFICIENT_SEATS"
    message = "Not enough seats are available"

    def __init__(self, seats_available: int) -> None:
        self.details = {"seats_available": seats_available}


class AlreadyCancelledError(DomainError):
    status_code = 409
    code = "ALREADY_CANCELLED"
    message = "Booking is already cancelled"


class StartTimeNotInFutureError(DomainError):
    status_code = 422
    code = "VALIDATION"
    message = "Request validation failed"
    fields = [{"loc": ["body", "starts_at"], "msg": "Start time must be in the future"}]  # noqa: RUF012


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exception: ApiError) -> JSONResponse:
        return error_response(
            status_code=exception.status_code,
            code=exception.code,
            message=exception.message,
        )

    @app.exception_handler(DomainError)
    async def domain_error_handler(
        request: Request, exception: DomainError
    ) -> JSONResponse:
        return error_response(
            status_code=exception.status_code,
            code=exception.code,
            message=exception.message,
            fields=exception.fields,
            details=getattr(exception, "details", None),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exception: RequestValidationError
    ) -> JSONResponse:
        # Only loc and msg are returned: Pydantic's input and ctx can echo
        # submitted values such as passwords.
        fields: list[dict[str, Any]] = [
            {"loc": list(error["loc"]), "msg": str(error["msg"])}
            for error in exception.errors()
        ]
        return error_response(
            status_code=422,
            code="VALIDATION",
            message="Request validation failed",
            fields=fields,
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(
        request: Request, exception: StarletteHTTPException
    ) -> JSONResponse:
        if exception.status_code in (404, 405):
            return error_response(
                status_code=404,
                code="NOT_FOUND",
                message="Resource not found",
            )
        return error_response(
            status_code=500,
            code="INTERNAL",
            message="An unexpected error occurred",
        )

    @app.exception_handler(Exception)
    async def unexpected_error_handler(
        request: Request, exception: Exception
    ) -> JSONResponse:
        logger.error("Unhandled exception", exc_info=exception)
        return error_response(
            status_code=500,
            code="INTERNAL",
            message="An unexpected error occurred",
        )


def error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    fields: list[dict[str, Any]] | None = None,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {"code": code, "message": message}
    if fields is not None:
        body["fields"] = fields
    if details is not None:
        body["details"] = details
    return JSONResponse(status_code=status_code, content=body)

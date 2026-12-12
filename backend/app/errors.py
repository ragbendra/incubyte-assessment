from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ServiceUnavailableError(Exception):
    pass


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exception: ApiError) -> JSONResponse:
        return error_response(
            status_code=exception.status_code,
            code=exception.code,
            message=exception.message,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exception: RequestValidationError
    ) -> JSONResponse:
        return error_response(
            status_code=422,
            code="VALIDATION",
            message="Request validation failed",
            fields=jsonable_encoder(exception.errors()),
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(
        request: Request, exception: StarletteHTTPException
    ) -> JSONResponse:
        if exception.status_code == 404:
            return error_response(
                status_code=404,
                code="NOT_FOUND",
                message="Resource not found",
            )
        return error_response(
            status_code=exception.status_code,
            code="INTERNAL",
            message="An unexpected error occurred",
        )

    @app.exception_handler(ServiceUnavailableError)
    async def service_unavailable_error_handler(
        request: Request, exception: ServiceUnavailableError
    ) -> JSONResponse:
        return error_response(
            status_code=503,
            code="SERVICE_UNAVAILABLE",
            message="Service temporarily unavailable",
        )

    @app.exception_handler(Exception)
    async def unexpected_error_handler(
        request: Request, exception: Exception
    ) -> JSONResponse:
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
) -> JSONResponse:
    body: dict[str, Any] = {"code": code, "message": message}
    if fields is not None:
        body["fields"] = fields
    return JSONResponse(status_code=status_code, content=body)

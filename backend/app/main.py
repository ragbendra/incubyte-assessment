import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.clock import Clock, SystemClock
from app.db import make_engine, make_session_factory
from app.errors import ApiError, install_error_handlers
from app.health import database_is_available
from app.routes_auth import router as auth_router
from app.routes_bookings import router as bookings_router
from app.routes_events import router as events_router
from app.settings import Settings


def create_app(clock: Clock | None = None) -> FastAPI:
    settings = Settings.from_environment()
    engine = make_engine(settings.database_url)
    is_production = os.environ.get("ENVIRONMENT", "").lower() == "production"

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        engine.dispose()

    app = FastAPI(
        docs_url=None if is_production else "/api/docs",
        redoc_url=None,
        openapi_url=None if is_production else "/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.clock = clock or SystemClock()
    app.state.session_factory = make_session_factory(engine)
    install_error_handlers(app)
    app.include_router(auth_router)
    app.include_router(bookings_router)
    app.include_router(events_router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        if not database_is_available(engine):
            raise ApiError(
                503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable"
            )
        return {}

    return app


app = create_app()

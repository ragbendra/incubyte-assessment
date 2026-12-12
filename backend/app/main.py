from fastapi import FastAPI

from app.db import make_session_factory
from app.errors import ServiceUnavailableError, install_error_handlers
from app.health import database_is_available
from app.routes_auth import router as auth_router
from app.routes_events import router as events_router
from app.settings import Settings


def create_app() -> FastAPI:
    settings = Settings.from_environment()
    app = FastAPI()
    app.state.settings = settings
    app.state.session_factory = make_session_factory(settings.database_url)
    install_error_handlers(app)
    app.include_router(auth_router)
    app.include_router(events_router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        if not database_is_available(settings.database_url):
            raise ServiceUnavailableError
        return {}

    return app


app = create_app()

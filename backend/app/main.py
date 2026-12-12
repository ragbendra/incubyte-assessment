from fastapi import FastAPI

from app.errors import ServiceUnavailableError, install_error_handlers
from app.health import database_is_available
from app.settings import Settings


def create_app() -> FastAPI:
    settings = Settings.from_environment()
    app = FastAPI()
    install_error_handlers(app)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        if not database_is_available(settings.database_url):
            raise ServiceUnavailableError
        return {}

    return app


app = create_app()

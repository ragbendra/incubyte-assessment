import os

from pydantic import BaseModel, ConfigDict


class Settings(BaseModel):
    model_config = ConfigDict(frozen=True)

    database_url: str
    jwt_secret: str

    @classmethod
    def from_environment(cls) -> "Settings":
        database_url = os.environ.get("DATABASE_URL")
        jwt_secret = os.environ.get("JWT_SECRET")

        if not database_url:
            raise ValueError("DATABASE_URL is required")
        if not jwt_secret:
            raise ValueError("JWT_SECRET is required")
        if jwt_secret.startswith("replace-with-"):
            raise ValueError("JWT_SECRET must not use a placeholder")
        if len(jwt_secret.encode("utf-8")) < 32:
            raise ValueError("JWT_SECRET must be at least 32 bytes")

        return cls(database_url=database_url, jwt_secret=jwt_secret)

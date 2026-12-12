import re
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StrictInt,
    field_serializer,
    field_validator,
)

CODE_PATTERN = re.compile(r"[A-Z0-9-]{3,20}", re.ASCII)
PRICE_PATTERN = re.compile(r"\d{1,7}(\.\d{1,2})?", re.ASCII)


class AuthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip().lower()
            if "\x00" in value:
                raise ValueError("Email must not contain NUL characters")
        return value

    @field_validator("password")
    @classmethod
    def reject_password_nul(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("Password must not contain NUL characters")
        return value


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    role: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class EventCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    name: str
    venue: str
    category: Literal["concert", "conference", "sports", "theatre"]
    starts_at: datetime
    price: str
    seats_available: StrictInt = Field(ge=0, le=100_000)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        value = value.strip().upper()
        if not CODE_PATTERN.fullmatch(value):
            raise ValueError("Code must be 3 to 20 letters, digits, or hyphens")
        return value

    @field_validator("name", "venue")
    @classmethod
    def normalize_text(cls, value: str) -> str:
        value = value.strip()
        if "\x00" in value or not 1 <= len(value) <= 120:
            raise ValueError("Text must be 1 to 120 characters without NUL characters")
        return value

    @field_validator("starts_at", mode="before")
    @classmethod
    def require_iso_string(cls, value: object) -> object:
        if not isinstance(value, str):
            raise ValueError("Start time must be an ISO-8601 string")  # noqa: TRY004
        return value

    @field_validator("starts_at")
    @classmethod
    def require_aware_start(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Start time must include a timezone")
        return value.astimezone(UTC)

    @field_validator("price")
    @classmethod
    def validate_price(cls, value: str) -> str:
        if not PRICE_PATTERN.fullmatch(value):
            raise ValueError(
                "Price must have up to 7 whole digits and 2 decimal places"
            )
        return value


class EventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    venue: str
    category: Literal["concert", "conference", "sports", "theatre"]
    starts_at: datetime
    price: Decimal
    seats_available: int

    @field_serializer("price")
    def serialize_price(self, price: Decimal) -> str:
        return f"{price:.2f}"

    @field_serializer("starts_at")
    def serialize_starts_at(self, starts_at: datetime) -> str:
        return starts_at.astimezone(UTC).isoformat()

import re
from datetime import UTC, date, datetime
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
    model_validator,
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


class RegisterRequest(AuthRequest):
    """Sign-up details. Login and the CLI keep using AuthRequest."""

    # Optional in the API so that email and password alone still register.
    # The web form requires it.
    full_name: str = ""

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        value = value.strip()
        if "\x00" in value or len(value) > 100:
            raise ValueError(
                "Name must be at most 100 characters without NUL characters"
            )
        return value


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class EventWriteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    name: str
    venue: str
    category: Literal["concert", "conference", "sports", "theatre"]
    starts_at: datetime
    price: str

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


class EventCreateRequest(EventWriteRequest):
    seats_available: StrictInt = Field(ge=0, le=100_000)


class EventUpdateRequest(EventWriteRequest):
    pass


class AddSeatsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seats: StrictInt = Field(ge=1, le=100_000)


class BookingCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tickets: StrictInt = Field(ge=1)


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


class EventSearchQuery(BaseModel):
    q: str | None = Field(default=None, max_length=100)
    name: str | None = Field(default=None, max_length=100)
    venue: str | None = Field(default=None, max_length=100)
    category: Literal["concert", "conference", "sports", "theatre"] | None = None
    date_from: date | None = None
    date_to: date | None = None
    price_min: str | None = None
    price_max: str | None = None

    @field_validator("price_min", "price_max")
    @classmethod
    def validate_price(cls, value: str | None) -> str | None:
        if value is not None and not PRICE_PATTERN.fullmatch(value):
            raise ValueError(
                "Price must have up to 7 whole digits and 2 decimal places"
            )
        return value

    @model_validator(mode="after")
    def validate_ranges(self) -> "EventSearchQuery":
        if (
            self.date_from is not None
            and self.date_to is not None
            and self.date_from > self.date_to
        ):
            raise ValueError("date_from must not be after date_to")
        if (
            self.price_min is not None
            and self.price_max is not None
            and Decimal(self.price_min) > Decimal(self.price_max)
        ):
            raise ValueError("price_min must not be above price_max")
        return self


class EventListResponse(BaseModel):
    items: list[EventResponse]


class BookingEventResponse(BaseModel):
    id: int
    name: str
    venue: str
    starts_at: datetime

    @field_serializer("starts_at")
    def serialize_starts_at(self, starts_at: datetime) -> str:
        return starts_at.astimezone(UTC).isoformat()


class BookingResponse(BaseModel):
    id: int
    event: BookingEventResponse
    tickets: int
    total_price: Decimal
    booked_at: datetime
    status: Literal["confirmed", "cancelled"]

    @field_serializer("total_price")
    def serialize_total_price(self, total_price: Decimal) -> str:
        return f"{total_price:.2f}"

    @field_serializer("booked_at")
    def serialize_booked_at(self, booked_at: datetime) -> str:
        return booked_at.astimezone(UTC).isoformat()


class BookingListResponse(BaseModel):
    items: list[BookingResponse]

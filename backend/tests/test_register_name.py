from conftest import Api
from httpx import Response


def register_named(api: Api, full_name: str) -> Response:
    response: Response = api.client.post(
        "/api/auth/register",
        json={
            "email": "asha@example.com",
            "password": "correct-password",
            "full_name": full_name,
        },
    )
    return response


def test_register_stores_the_trimmed_full_name_and_login_returns_it(api: Api) -> None:
    response = register_named(api, "  Asha Rai  ")

    assert response.status_code == 201
    assert response.json()["full_name"] == "Asha Rai"
    assert api.login("asha@example.com").json()["user"]["full_name"] == "Asha Rai"


def test_register_without_a_full_name_still_works(api: Api) -> None:
    assert api.register().json()["full_name"] == ""


def test_register_rejects_a_full_name_over_100_characters(api: Api) -> None:
    api.assert_error(register_named(api, "a" * 101), status_code=422, code="VALIDATION")


def test_register_rejects_a_nul_character_in_the_full_name(api: Api) -> None:
    api.assert_error(register_named(api, "a\x00b"), status_code=422, code="VALIDATION")

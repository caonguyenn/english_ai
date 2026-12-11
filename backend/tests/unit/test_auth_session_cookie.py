"""C-F refresh-cookie routes: cookie flags, refresh exchange, expiry handling, logout."""
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.routes import auth_session

app = FastAPI()
app.include_router(auth_session.router, prefix="/api/v1")
TOKEN = "r" * 40


def _client() -> TestClient:
    return TestClient(app, base_url="https://testserver")


def test_session_sets_httponly_scoped_cookie():
    resp = _client().post("/api/v1/auth/session", json={"refresh_token": TOKEN})
    assert resp.status_code == 204
    cookie = resp.headers["set-cookie"]
    assert "ea_refresh=" in cookie and "HttpOnly" in cookie
    assert "Path=/api/v1/auth" in cookie and "samesite=lax" in cookie.lower()


def test_refresh_without_cookie_is_401():
    assert _client().post("/api/v1/auth/refresh").status_code == 401


def test_refresh_exchanges_cookie_for_access_token():
    cognito = MagicMock()
    cognito.initiate_auth.return_value = {"AuthenticationResult": {"AccessToken": "acc", "ExpiresIn": 3600}}
    with patch.object(auth_session, "_cognito", return_value=cognito):
        c = _client()
        c.cookies.set("ea_refresh", TOKEN, path="/api/v1/auth")
        resp = c.post("/api/v1/auth/refresh")
    assert resp.status_code == 200
    assert resp.json() == {"access_token": "acc", "expires_in": 3600}
    assert cognito.initiate_auth.call_args.kwargs["AuthParameters"] == {"REFRESH_TOKEN": TOKEN}


def test_refresh_with_revoked_token_clears_cookie():
    cognito = MagicMock()
    cognito.initiate_auth.side_effect = ClientError(
        {"Error": {"Code": "NotAuthorizedException", "Message": "revoked"}}, "InitiateAuth"
    )
    with patch.object(auth_session, "_cognito", return_value=cognito):
        c = _client()
        c.cookies.set("ea_refresh", TOKEN, path="/api/v1/auth")
        resp = c.post("/api/v1/auth/refresh")
    assert resp.status_code == 401
    assert 'ea_refresh=""' in resp.headers["set-cookie"] or "Max-Age=0" in resp.headers["set-cookie"]


def test_logout_revokes_and_clears_even_if_revoke_fails():
    cognito = MagicMock()
    cognito.revoke_token.side_effect = ClientError({"Error": {"Code": "X", "Message": ""}}, "RevokeToken")
    with patch.object(auth_session, "_cognito", return_value=cognito):
        c = _client()
        c.cookies.set("ea_refresh", TOKEN, path="/api/v1/auth")
        resp = c.post("/api/v1/auth/logout")
    assert resp.status_code == 204
    cognito.revoke_token.assert_called_once()
    assert "ea_refresh=" in resp.headers["set-cookie"]

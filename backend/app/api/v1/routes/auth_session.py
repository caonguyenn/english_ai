"""Refresh-token cookie routes (contract C-F).

The Cognito RefreshToken lives only in an HttpOnly cookie scoped to /api/v1/auth, so page
JS can never read it; the short-lived AccessToken stays in frontend memory. Cognito calls
are sync boto3, so they run in a threadpool to keep the event loop free.
"""
import logging
from functools import lru_cache
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Cookie, HTTPException, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

COOKIE_NAME = "ea_refresh"
COOKIE_PATH = "/api/v1/auth"
COOKIE_MAX_AGE = 30 * 24 * 3600  # Cognito default refresh-token validity


class RefreshTokenIn(BaseModel):
    refresh_token: str = Field(min_length=20, max_length=4096)


class AccessTokenOut(BaseModel):
    access_token: str
    expires_in: int


@lru_cache(maxsize=1)
def _cognito() -> Any:
    return boto3.client("cognito-idp", region_name=settings.COGNITO_REGION)


def _set_cookie(response: Response, value: str) -> None:
    response.set_cookie(
        COOKIE_NAME,
        value,
        max_age=COOKIE_MAX_AGE,
        path=COOKIE_PATH,
        httponly=True,
        secure=settings.ENVIRONMENT != "development",
        samesite="lax",
    )


def _clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path=COOKIE_PATH)


@router.post("/session", status_code=204)
async def store_refresh_token(body: RefreshTokenIn, response: Response) -> Response:
    """Move the refresh token from the login response into an HttpOnly cookie."""
    _set_cookie(response, body.refresh_token)
    response.status_code = 204
    return response


@router.post("/refresh", response_model=AccessTokenOut)
async def refresh_access_token(
    response: Response, ea_refresh: str | None = Cookie(default=None)
) -> AccessTokenOut | Response:
    """Exchange the cookie's refresh token for a new access token."""
    if not ea_refresh:
        raise HTTPException(status_code=401, detail="No session")
    try:
        result = await run_in_threadpool(
            _cognito().initiate_auth,
            AuthFlow="REFRESH_TOKEN_AUTH",
            ClientId=settings.COGNITO_APP_CLIENT_ID,
            AuthParameters={"REFRESH_TOKEN": ea_refresh},
        )
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in ("NotAuthorizedException", "UserNotFoundException"):
            # Expired/revoked token: clear it so the client stops retrying.
            # Raising would drop this response's headers, so return the 401 explicitly.
            err = Response(status_code=401, content='{"detail":"Session expired"}', media_type="application/json")
            _clear_cookie(err)
            return err
        logger.error("Cognito refresh failed: %s", code)
        raise HTTPException(status_code=503, detail="Auth provider unavailable") from exc
    except BotoCoreError as exc:
        logger.error("Cognito refresh transport error: %s", exc)
        raise HTTPException(status_code=503, detail="Auth provider unavailable") from exc

    auth = result.get("AuthenticationResult", {})
    # Cognito returns a new refresh token only when token rotation is enabled
    if auth.get("RefreshToken"):
        _set_cookie(response, auth["RefreshToken"])
    return AccessTokenOut(access_token=auth["AccessToken"], expires_in=int(auth.get("ExpiresIn", 3600)))


@router.post("/logout", status_code=204)
async def logout(response: Response, ea_refresh: str | None = Cookie(default=None)) -> Response:
    """Clear the cookie and best-effort revoke the refresh token at Cognito."""
    if ea_refresh:
        try:
            await run_in_threadpool(
                _cognito().revoke_token, Token=ea_refresh, ClientId=settings.COGNITO_APP_CLIENT_ID
            )
        except (ClientError, BotoCoreError) as exc:
            logger.warning("Cognito revoke_token failed (cookie still cleared): %s", exc)
    _clear_cookie(response)
    response.status_code = 204
    return response

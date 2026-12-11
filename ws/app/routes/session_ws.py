"""WebSocket route: /ws/session

Query params:
  type  — class | playground | placement | mock_test
  ref_id — required for class/playground, omitted for placement and mock_test

Auth flow (first-message pattern — browsers cannot set WS headers):
  1. Accept connection
  2. Wait up to 5 s for {"type":"auth","token":"<AccessToken>","session_id":"<uuid>"}
  3. Validate JWT; close 1008 on failure
  4. Validate session ownership + type/ref match via C-C (GET /sessions/{id})
  5. Initialize Bedrock stream and spawn background tasks
  6. On session end (finally), send transcript to C-A (POST /sessions/{id}/end)
"""
import asyncio
import json
import logging
import time

import httpx
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query

from app.auth import authenticate_websocket
from app.config import settings
from app.services.bedrock_stream import BedrockStreamManager
from app.services.prompt_builder import build_system_prompt
from app.services.tool_handler import ToolHandler

logger = logging.getLogger(__name__)
router = APIRouter()

_VALID_TYPES = {"class", "playground", "placement", "mock_test"}
REST_BASE = f"{settings.REST_BASE_URL}/api/v1"


# ---------------------------------------------------------------------------
# Background helper coroutines
# ---------------------------------------------------------------------------

async def _send_transcript(session_id: str, student_sub: str, transcript: list) -> None:
    """Send transcript to C-A endpoint (internal secret). Best-effort, never raises.

    Always called — even with zero turns — so the backend marks the session ended
    (it sets analysis_status="unavailable" when there is no USER turn).
    """
    internal_headers = {"X-Internal-Secret": settings.INTERNAL_SECRET}
    payload = {
        "student_sub": student_sub,
        "transcript": {"turns": transcript},
    }
    try:
        async with httpx.AsyncClient(base_url=REST_BASE, timeout=10.0) as client:
            resp = await client.post(
                f"/sessions/{session_id}/end",
                json=payload,
                headers=internal_headers,
            )
        if resp.status_code == 200:
            logger.info("Transcript sent — session_id=%s turns=%d", session_id, len(transcript))
        else:
            logger.error(
                "Transcript send failed — session_id=%s status=%d body=%s",
                session_id, resp.status_code, resp.text,
            )
    except Exception as exc:
        logger.error("Transcript send exception — session_id=%s: %s", session_id, exc)


async def _forward_responses(websocket: WebSocket, stream: BedrockStreamManager) -> None:
    """Dequeue Bedrock events and forward to the WebSocket client as JSON."""
    try:
        while stream.is_active:
            response = await stream.output_queue.get()
            await websocket.send_json(response)
    except Exception as exc:
        logger.error("Error forwarding response to client: %s", exc)


async def _keepalive(stream: BedrockStreamManager, last_client_audio_ref: dict) -> None:
    """Send silence only when no client audio for >300ms (H3 fix)."""
    silence = b"\x00\x00" * 3200  # 100 ms @ 16 kHz 16-bit mono
    while stream.is_active:
        await asyncio.sleep(0.3)
        if not stream.is_active:
            break
        # Send keepalive silence only if client hasn't sent audio for >300ms
        if (time.monotonic() - last_client_audio_ref["ts"]) > 0.3:
            stream.add_audio_chunk(silence)


async def _watch_stream(websocket: WebSocket, stream: BedrockStreamManager) -> None:
    """Close the WebSocket when the Bedrock stream terminates."""
    while stream.is_active:
        await asyncio.sleep(1)
    try:
        await websocket.close()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Main endpoint
# ---------------------------------------------------------------------------

@router.websocket("/ws/session")
async def websocket_session(
    websocket: WebSocket,
    type: str = Query(..., description="Session type: class | playground | placement | mock_test"),
    ref_id: str | None = Query(None, description="class_id or topic_id (UUID); omit for placement"),
) -> None:
    # -- Validate query params BEFORE accepting (cannot send 1008 before accept on most clients,
    #    but we still guard here to fail fast after accept)
    if type not in _VALID_TYPES:
        await websocket.accept()
        await websocket.close(code=1008, reason="Invalid session type")
        return
    # placement and mock_test sessions have no ref_id — only class/playground require it
    if type in ("class", "playground") and ref_id is None:
        await websocket.accept()
        await websocket.close(code=1008, reason="ref_id required for class and playground sessions")
        return

    await websocket.accept()

    # -- First-message auth
    payload = await authenticate_websocket(websocket)
    if payload is None:
        return  # already closed with 1008

    student_sub: str = payload.get("sub", "")
    session_id: str = payload["_session_id"]
    # Preserve raw token so prompt_builder and tool_handler can call REST API
    # on behalf of the authenticated student.
    token: str = payload.get("_token", "")

    await websocket.send_json({"event": {"connectionStatus": {"status": "authenticated"}}})

    # -- Session validation (C-C): verify ownership + type/ref match + not ended
    headers = {"Authorization": f"Bearer {token}"}
    try:
        async with httpx.AsyncClient(base_url=REST_BASE, timeout=5.0) as client:
            resp = await client.get(f"/sessions/{session_id}", headers=headers)
        if resp.status_code != 200:
            await websocket.close(code=1008, reason="Session validation failed")
            return
        session_data = resp.json()
        if session_data.get("session_type") != type:
            await websocket.close(code=1008, reason="Session type mismatch")
            return
        if type == "class" and str(session_data.get("class_id")) != str(ref_id):
            await websocket.close(code=1008, reason="Class ID mismatch")
            return
        if type == "playground" and str(session_data.get("topic_id")) != str(ref_id):
            await websocket.close(code=1008, reason="Topic ID mismatch")
            return
        if session_data.get("ended_at") is not None:
            await websocket.close(code=1008, reason="Session already ended")
            return
    except Exception as exc:
        logger.error("Session validation error: %s", exc)
        await websocket.close(code=1011, reason="Session validation error")
        return

    # -- Build session components
    system_prompt = await build_system_prompt(type, ref_id, token)

    async def _send_level_up_event(result: dict) -> None:
        """Forward approved level-up to the frontend as a WS JSON event."""
        new_module_id = result.get("new_module_id")
        try:
            await websocket.send_json({
                "event": {
                    "levelUp": {
                        "from_module": result.get("from_module", ""),
                        "to_module": result.get("to_module", ""),
                        "to_module_id": str(new_module_id) if new_module_id else None,
                        "band": result.get("new_band", 0),
                    }
                }
            })
        except Exception as exc:
            logger.warning("Failed to send level-up event to client: %s", exc)

    async def _send_class_complete_event(result: dict) -> None:
        """Forward class completion + XP award to the frontend as a WS JSON event."""
        try:
            await websocket.send_json({
                "event": {
                    "classComplete": {
                        "xp_awarded": result.get("xp_awarded", 0),
                        "class_title": result.get("class_title", ""),
                        "reason": result.get("reason", ""),
                    }
                }
            })
        except Exception as exc:
            logger.warning("Failed to send class-complete event to client: %s", exc)

    async def _send_cue_card_event(result: dict) -> None:
        """Forward cue card to the frontend as a WS JSON event (C-D)."""
        try:
            await websocket.send_json({
                "event": {
                    "cueCard": {
                        "topic": result.get("topic", ""),
                        "bullets": result.get("bullets", []),
                    }
                }
            })
        except Exception as exc:
            logger.warning("Failed to send cue card event to client: %s", exc)

    tool_handler = ToolHandler(
        student_sub=student_sub,
        session_id=session_id,
        session_type=type,
        ref_id=ref_id,
        token=token,
        on_level_up=_send_level_up_event,
        on_complete=_send_class_complete_event,
        on_cue_card=_send_cue_card_event,
    )
    stream = BedrockStreamManager(tool_handler=tool_handler, session_type=type)

    try:
        await stream.initialize_stream(system_prompt)
    except Exception as exc:
        logger.error("Failed to initialize Bedrock stream: %s", exc)
        await stream.close()
        # Session is validated + owned by this student: end it so it isn't left open forever
        await _send_transcript(session_id, student_sub, [])
        await websocket.close(code=1011, reason="Stream initialization failed")
        return

    logger.info(
        "Session started — student=%s session_id=%s type=%s ref_id=%s",
        student_sub, session_id, type, ref_id,
    )

    # Track last client audio timestamp for keepalive gating
    last_client_audio_ref = {"ts": time.monotonic()}

    forward_task = asyncio.create_task(_forward_responses(websocket, stream))
    keepalive_task = asyncio.create_task(_keepalive(stream, last_client_audio_ref))
    watch_task = asyncio.create_task(_watch_stream(websocket, stream))

    try:
        while True:
            message = await websocket.receive()
            mtype = message.get("type", "")
            if mtype == "websocket.disconnect":
                break
            if message.get("bytes"):
                last_client_audio_ref["ts"] = time.monotonic()
                stream.add_audio_chunk(message["bytes"])
            elif message.get("text"):
                if message["text"] == "close":
                    break
    except WebSocketDisconnect:
        logger.info("Client disconnected — student=%s session_id=%s", student_sub, session_id)
    except RuntimeError:
        pass  # WebSocket already closed (stream ended first)
    finally:
        forward_task.cancel()
        keepalive_task.cancel()
        watch_task.cancel()
        try:
            await stream.close()
        except Exception as exc:  # never let cleanup failure skip session finalization
            logger.error("stream.close failed — session_id=%s: %s", session_id, exc)

        # Send transcript to C-A endpoint (internal secret)
        await _send_transcript(session_id, student_sub, stream.transcript)

        logger.info(
            "Session closed — student=%s session_id=%s scores=%s turns=%d",
            student_sub, session_id, tool_handler.recorded_scores, len(stream.transcript),
        )

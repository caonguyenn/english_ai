"""Unit tests for transcript accumulation, tool handling, and keepalive logic.

Transcript tests replay realistic Nova Sonic output event sequences through
BedrockStreamManager._handle_bytes (no network).
"""
import asyncio
import json
import time
from unittest.mock import AsyncMock, MagicMock, patch


def _stream(session_type: str = "class"):
    from app.services.bedrock_stream import BedrockStreamManager

    return BedrockStreamManager(tool_handler=MagicMock(), session_type=session_type)


def _feed(stream, *events: dict) -> None:
    for e in events:
        stream._handle_bytes(json.dumps({"event": e}).encode())


def _cs(role: str, ctype: str, stage: str | None = None) -> dict:
    body: dict = {"role": role, "type": ctype}
    if stage:
        body["additionalModelFields"] = json.dumps({"generationStage": stage})
    return {"contentStart": body}


def _text(content: str) -> dict:
    return {"textOutput": {"content": content}}


def _ce(ctype: str) -> dict:
    return {"contentEnd": {"type": ctype}}


def _assistant_turn(text: str) -> list[dict]:
    """Nova Sonic order: SPECULATIVE text → AUDIO → FINAL text (no completionEnd per turn)."""
    return [
        _cs("ASSISTANT", "TEXT", "SPECULATIVE"), _text(text), _ce("TEXT"),
        _cs("ASSISTANT", "AUDIO"), {"audioOutput": {"content": "AAAA"}}, _ce("AUDIO"),
        _cs("ASSISTANT", "TEXT", "FINAL"), _text(text), _ce("TEXT"),
    ]


def test_multi_turn_transcript_without_completion_end():
    """Every turn is captured even though completionEnd never fires between turns."""
    s = _stream()
    _feed(
        s,
        *_assistant_turn("Hi, how are you?"),
        _cs("USER", "TEXT"), _text("I'm fine"), _text("thanks"), _ce("TEXT"),
        *_assistant_turn("Great."),
    )
    assert [(t["role"], t["text"]) for t in s.transcript] == [
        ("ASSISTANT", "Hi, how are you?"),
        ("USER", "I'm fine thanks"),
        ("ASSISTANT", "Great."),
    ]
    assert all(isinstance(t["ts"], float) for t in s.transcript)


def test_speculative_text_never_recorded():
    s = _stream()
    _feed(s, _cs("ASSISTANT", "TEXT", "SPECULATIVE"), _text("draft"), _ce("TEXT"))
    assert s.transcript == []


def test_interrupted_turn_keeps_spoken_text_but_not_marker():
    s = _stream()
    _feed(
        s,
        _cs("ASSISTANT", "TEXT", "FINAL"), _text("some text"),
        _text('{ "interrupted" : true }'), _ce("TEXT"),
    )
    assert [(t["role"], t["text"]) for t in s.transcript] == [("ASSISTANT", "some text")]


def test_send_error_during_rotation_keeps_session_alive():
    s = _stream()
    s._is_active = True
    s._stream = MagicMock()
    s._stream.input_stream.send = AsyncMock(side_effect=RuntimeError("old stream closed"))
    s._rotating = True
    asyncio.run(s._send("{}"))
    assert s._is_active is True
    s._rotating = False
    asyncio.run(s._send("{}"))
    assert s._is_active is False  # outside rotation a dead stream does end the session


def test_tool_result_dropped_if_stream_rotated_mid_call():
    s = _stream()
    s._is_active = True
    first = MagicMock()
    first.input_stream.send = AsyncMock()
    s._stream = first

    async def slow_tool(name, data):
        s._stream = MagicMock()  # rotation swapped streams while the tool ran
        s._stream.input_stream.send = AsyncMock()
        return {"ok": True}

    s.tool_handler.process_tool = slow_tool
    asyncio.run(s._execute_tool("record_skill_score", {"content": "{}"}, "tu-1", "c-1"))
    first.input_stream.send.assert_not_called()
    s._stream.input_stream.send.assert_not_called()


def test_assistant_speaking_only_during_audio():
    s = _stream()
    _feed(s, _cs("ASSISTANT", "TEXT", "SPECULATIVE"))
    assert not s.assistant_speaking
    _feed(s, _cs("ASSISTANT", "AUDIO"))
    assert s.assistant_speaking
    _feed(s, _ce("AUDIO"))
    assert not s.assistant_speaking


def test_superseded_stream_end_does_not_end_session():
    """During rotation the old stream's response task ending must not kill the session."""
    s = _stream()
    s._is_active = True
    old, new = MagicMock(), MagicMock()

    async def empty_output():
        async def gen():
            return
            yield  # pragma: no cover
        return None, gen()

    old.await_output = empty_output
    s._stream = new  # rotation already swapped streams
    asyncio.run(s._process_responses(old))
    assert s._is_active is True

    new.await_output = empty_output
    asyncio.run(s._process_responses(new))
    assert s._is_active is False  # current stream ending does end the session


def _handler(session_type: str = "class", **kw):
    from app.services.tool_handler import ToolHandler

    return ToolHandler(
        student_sub="sub123", session_id="sess123", session_type=session_type,
        ref_id="ref123", token="token123", **kw,
    )


def _patched_client(status: int = 201):
    resp = MagicMock(status_code=status, text="")
    client = MagicMock()
    client.post = AsyncMock(return_value=resp)
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, client


def test_skill_score_whole_float_accepted_and_sent_internally():
    cm, client = _patched_client()
    with patch("app.services.tool_handler.httpx.AsyncClient", return_value=cm):
        result = asyncio.run(_handler()._record_skill_score({"skill": "grammar", "score": 85.0}))
    assert result == {"status": "recorded", "skill": "grammar", "score": 85}
    _, kwargs = client.post.call_args
    assert "X-Internal-Secret" in kwargs["headers"]
    assert "Authorization" not in kwargs["headers"]
    assert kwargs["json"]["student_sub"] == "sub123"


def test_skill_score_rejects_bad_values_without_network():
    cm, client = _patched_client()
    with patch("app.services.tool_handler.httpx.AsyncClient", return_value=cm):
        for bad in (85.5, float("nan"), float("inf"), 101, -1, "90"):
            result = asyncio.run(_handler()._record_skill_score({"skill": "grammar", "score": bad}))
            assert "error" in result, bad
    client.post.assert_not_called()


def test_cue_card_only_mock_test():
    async def run() -> None:
        result = await _handler("class")._show_cue_card({"topic": "Test", "bullets": ["a"]})
        assert "only valid for mock_test" in result.get("error", "")

        seen: list[dict] = []

        async def cb(data: dict) -> None:
            seen.append(data)

        result = await _handler("mock_test", on_cue_card=cb)._show_cue_card(
            {"topic": "Test", "bullets": ["a", "b", "c"]}
        )
        assert result.get("status") == "shown"
        assert seen and seen[0]["topic"] == "Test"

    asyncio.run(run())


def test_keepalive_only_when_client_silent():
    from app.routes.session_ws import _keepalive

    class FakeStream:
        def __init__(self, ticks: int) -> None:
            self.ticks = ticks
            self.chunks: list[bytes] = []

        @property
        def is_active(self) -> bool:
            self.ticks -= 1
            return self.ticks > 0

        def add_audio_chunk(self, b: bytes) -> None:
            self.chunks.append(b)

    talking = FakeStream(ticks=3)
    ref = {"ts": time.monotonic() + 10}  # client audio "just arrived" for the whole test
    asyncio.run(_keepalive(talking, ref))
    assert talking.chunks == []

    silent = FakeStream(ticks=3)
    asyncio.run(_keepalive(silent, {"ts": 0.0}))
    assert silent.chunks and set(silent.chunks[0]) == {0}

"""BedrockStreamManager — bidirectional NovaSonic streaming via aws_sdk_bedrock_runtime.

Event JSON builders live in bedrock_events.py.
Transcript accumulation: USER + ASSISTANT (non-SPECULATIVE) text from textOutput events.
Stream rotation: automatically rotate the stream at SESSION_ROTATE_SECONDS to prevent 8-min cap.
"""
import asyncio
import base64
import json
import logging
import time
import uuid
from typing import TYPE_CHECKING

from aws_sdk_bedrock_runtime.client import (
    BedrockRuntimeClient,
    InvokeModelWithBidirectionalStreamOperationInput,
)
from aws_sdk_bedrock_runtime.config import Config
from aws_sdk_bedrock_runtime.models import (
    BidirectionalInputPayloadPart,
    InvokeModelWithBidirectionalStreamInputChunk,
    InvokeModelWithBidirectionalStreamOutputChunk,
)
from smithy_aws_core.identity.environment import EnvironmentCredentialsResolver

from app.config import settings
import app.services.bedrock_events as ev

if TYPE_CHECKING:
    from app.services.tool_handler import ToolHandler

logger = logging.getLogger(__name__)


class BedrockStreamManager:
    """Manages bidirectional streaming with Amazon NovaSonic via Bedrock."""

    def __init__(
        self,
        tool_handler: "ToolHandler",
        session_type: str,
        model_id: str = "",
        region: str = "",
    ) -> None:
        self.tool_handler = tool_handler
        self.session_type = session_type
        self.model_id = model_id or settings.BEDROCK_MODEL_ID
        self.region = region or settings.AWS_REGION

        self.audio_input_queue: asyncio.Queue = asyncio.Queue()
        self.output_queue: asyncio.Queue = asyncio.Queue()

        self._is_active = False
        self._closed = False
        self.barge_in = False
        self.role: str | None = None
        self._content_type: str | None = None  # TEXT | AUDIO | TOOL of the current output block
        self._rotating = False  # True while swapping Bedrock streams — old stream ending must not end the session
        self.display_assistant_text = False
        self.assistant_speaking = False

        # Transcript accumulation for C-A
        self.transcript: list[dict[str, str | float]] = []
        self._session_start_time = time.time()
        self._current_assistant_text = ""
        self._send_error_logged = False  # H5: log flood protection

        # Stream rotation tracking
        self._stream_start_time = time.time()
        self._system_prompt = ""

        self.prompt_name = str(uuid.uuid4())
        self.content_name = str(uuid.uuid4())
        self.audio_content_name = str(uuid.uuid4())

        self._tool_name = ""
        self._tool_use_id = ""
        self._tool_content: dict = {}
        self.pending_tool_tasks: dict[str, asyncio.Task] = {}

        self._client: BedrockRuntimeClient | None = None
        self._stream = None
        self._response_task: asyncio.Task | None = None
        self._audio_task: asyncio.Task | None = None

    @property
    def is_active(self) -> bool:
        return self._is_active and not self._closed

    # ------------------------------------------------------------------
    # Initialization
    # ------------------------------------------------------------------

    def _init_client(self) -> None:
        config = Config(
            endpoint_uri=f"https://bedrock-runtime.{self.region}.amazonaws.com",
            region=self.region,
            aws_credentials_identity_resolver=EnvironmentCredentialsResolver(),
        )
        self._client = BedrockRuntimeClient(config=config)

    async def initialize_stream(self, system_prompt: str) -> None:
        """Open bidirectional stream and send session + prompt init events."""
        self._system_prompt = system_prompt
        self._stream_start_time = time.time()

        if not self._client:
            self._init_client()

        self._stream = await self._client.invoke_model_with_bidirectional_stream(  # type: ignore[union-attr]
            InvokeModelWithBidirectionalStreamOperationInput(model_id=self.model_id)
        )
        self._is_active = True

        tools = ev.get_tools(self.session_type)
        for event in (
            ev.SESSION_START,
            ev.prompt_start(self.prompt_name, tools),
            ev.text_content_start(self.prompt_name, self.content_name, "SYSTEM"),
            ev.text_input(self.prompt_name, self.content_name, system_prompt),
            ev.content_end(self.prompt_name, self.content_name),
        ):
            await self._send(event)
            await asyncio.sleep(0.05)

        await self._send(ev.audio_content_start(self.prompt_name, self.audio_content_name))

        self._response_task = asyncio.create_task(self._process_responses(self._stream))
        self._audio_task = asyncio.create_task(self._process_audio_input())
        self._rotation_task = asyncio.create_task(self._watch_rotation())
        await asyncio.sleep(0.1)
        logger.info("Bedrock stream initialized — model=%s", self.model_id)

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def add_audio_chunk(self, audio_bytes: bytes) -> None:
        """Non-blocking enqueue of raw PCM audio bytes (16-bit, 16 kHz, mono)."""
        self.audio_input_queue.put_nowait(audio_bytes)

    @staticmethod
    def _chunk(event_json: str) -> InvokeModelWithBidirectionalStreamInputChunk:
        return InvokeModelWithBidirectionalStreamInputChunk(
            value=BidirectionalInputPayloadPart(bytes_=event_json.encode("utf-8"))
        )

    async def _send_strict(self, event_json: str) -> None:
        """Send to the current stream and RAISE on failure (used for rotation setup)."""
        await self._stream.input_stream.send(self._chunk(event_json))  # type: ignore[union-attr]

    async def _send(self, event_json: str) -> None:
        if not self._stream or not self._is_active:
            return
        try:
            await self._stream.input_stream.send(self._chunk(event_json))
            self._send_error_logged = False  # Reset on success
        except Exception as exc:
            # Log once per break to avoid per-chunk flood
            if not self._send_error_logged:
                logger.error("Error sending event to Bedrock: %s", exc)
                self._send_error_logged = True
            if not self._rotating:  # in-flight chunk hit the old, closing stream — harmless
                self._is_active = False

    # ------------------------------------------------------------------
    # Background tasks
    # ------------------------------------------------------------------

    async def _process_audio_input(self) -> None:
        while self._is_active:
            try:
                audio_bytes = await self.audio_input_queue.get()
                if self._rotating:
                    continue  # drop ~ms of audio: new stream isn't ready for audioInput yet
                b64 = base64.b64encode(audio_bytes).decode("utf-8")
                await self._send(ev.audio_input(self.prompt_name, self.audio_content_name, b64))
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error("Audio input error: %s", exc)

    async def _watch_rotation(self) -> None:
        """Watch for rotation threshold and rotate stream with condensed history."""
        while self._is_active:
            await asyncio.sleep(10)  # Check every 10s
            elapsed = time.time() - self._stream_start_time
            if elapsed >= settings.SESSION_ROTATE_SECONDS:
                # Wait for a turn boundary (not mid-speech) or force after +60s
                for _ in range(6):  # 6 × 10s = 60s max wait (rotate default 360s → <480s cap)
                    if not self.assistant_speaking and not self.pending_tool_tasks:
                        break
                    await asyncio.sleep(10)
                await self._rotate_stream()

    async def _rotate_stream(self) -> None:
        """Rotate to a new Bedrock stream with condensed history."""
        if not self.is_active:
            return
        logger.info("Rotating Bedrock stream — session uptime %.1fs", time.time() - self._session_start_time)
        self._rotating = True
        try:
            await self._open_rotated_stream()
        except Exception as exc:
            logger.error("Bedrock stream rotation failed — ending session: %s", exc)
            self._is_active = False
        finally:
            self._rotating = False

    async def _open_rotated_stream(self) -> None:
        # Close old stream input directly (not via _send: a failure here must not end the session)
        old_stream = self._stream
        for event_json in (
            ev.content_end(self.prompt_name, self.audio_content_name),
            ev.prompt_end(self.prompt_name),
            ev.SESSION_END,
        ):
            try:
                await old_stream.input_stream.send(self._chunk(event_json))  # type: ignore[union-attr]
            except Exception:
                break
        try:
            await old_stream.input_stream.close()  # type: ignore[union-attr]
        except Exception:
            pass

        # Open new stream
        self._stream = await self._client.invoke_model_with_bidirectional_stream(  # type: ignore[union-attr]
            InvokeModelWithBidirectionalStreamOperationInput(model_id=self.model_id)
        )
        self._stream_start_time = time.time()

        # Generate fresh UUIDs for the new prompt
        self.prompt_name = str(uuid.uuid4())
        self.content_name = str(uuid.uuid4())
        self.audio_content_name = str(uuid.uuid4())

        # Send session init + system prompt + condensed history (last N turns as text)
        tools = ev.get_tools(self.session_type)
        await self._send_strict(ev.SESSION_START)
        await asyncio.sleep(0.05)
        await self._send_strict(ev.prompt_start(self.prompt_name, tools))
        await asyncio.sleep(0.05)
        await self._send_strict(ev.text_content_start(self.prompt_name, self.content_name, "SYSTEM"))
        await self._send_strict(ev.text_input(self.prompt_name, self.content_name, self._system_prompt))
        await self._send_strict(ev.content_end(self.prompt_name, self.content_name))
        await asyncio.sleep(0.05)

        # Inject last 10 turns as USER/ASSISTANT text content blocks
        history_turns = self.transcript[-10:] if len(self.transcript) > 10 else self.transcript
        for idx, turn in enumerate(history_turns):
            cname = f"history-{idx}"
            role = turn["role"]
            text = turn["text"]
            await self._send_strict(ev.text_content_start(self.prompt_name, cname, role))
            await self._send_strict(ev.text_input(self.prompt_name, cname, text))
            await self._send_strict(ev.content_end(self.prompt_name, cname))
            await asyncio.sleep(0.02)

        # Resume audio content
        await self._send_strict(ev.audio_content_start(self.prompt_name, self.audio_content_name))

        # Restart response processing for new stream
        if self._response_task and not self._response_task.done():
            self._response_task.cancel()
        self._response_task = asyncio.create_task(self._process_responses(self._stream))

        logger.info("Bedrock stream rotated successfully")

    async def _process_responses(self, stream: object) -> None:
        try:
            # await_output() must be called exactly once per stream to get the output stream
            _, output_stream = await stream.await_output()  # type: ignore[attr-defined]
            async for chunk in output_stream:
                if isinstance(chunk, InvokeModelWithBidirectionalStreamOutputChunk):
                    if chunk.value and chunk.value.bytes_:
                        self._handle_bytes(chunk.value.bytes_)
        except StopAsyncIteration:
            pass
        except Exception as exc:
            logger.error("Bedrock response error: %s", exc)
        finally:
            logger.info("Bedrock response stream ended")
            # Only the CURRENT stream ending ends the session; a superseded one ends during rotation.
            if stream is self._stream and not self._rotating:
                self._is_active = False

    def _handle_bytes(self, raw: bytes) -> None:
        try:
            data = json.loads(raw.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.output_queue.put_nowait({"raw_data": raw.decode("utf-8", errors="replace")})
            return

        event = data.get("event", {})

        if "contentStart" in event:
            cs = event["contentStart"]
            self.role = cs.get("role")
            self._content_type = cs.get("type")
            self.display_assistant_text = False
            extra = cs.get("additionalModelFields", "")
            if extra:
                try:
                    self.display_assistant_text = (
                        json.loads(extra).get("generationStage") == "SPECULATIVE"
                    )
                except json.JSONDecodeError:
                    pass
            if self.role == "ASSISTANT" and self._content_type == "AUDIO":
                self.assistant_speaking = True
            self._current_assistant_text = ""
        elif "audioOutput" in event:
            self.assistant_speaking = True
        elif "contentEnd" in event and event["contentEnd"].get("type") == "AUDIO":
            self.assistant_speaking = False
        elif "contentEnd" in event and event["contentEnd"].get("type") == "TEXT":
            # A FINAL (non-speculative) ASSISTANT text block is complete — commit it.
            # completionEnd is NOT per-turn, so it can't be the commit point.
            if self.role == "ASSISTANT" and not self.display_assistant_text:
                self._commit_assistant_text()
        elif "completionEnd" in event:
            self.assistant_speaking = False
            self._commit_assistant_text()
        elif "textOutput" in event:
            content = event["textOutput"].get("content", "")
            if '{ "interrupted" : true }' in content:
                self.barge_in = True
                self.assistant_speaking = False
                self._commit_assistant_text()  # keep the part spoken before the barge-in
            elif self.role == "USER":
                self._append_turn("USER", content)
            elif self.role == "ASSISTANT" and not self.display_assistant_text:
                self._current_assistant_text += content
        elif "toolUse" in event:
            self._tool_name = event["toolUse"].get("toolName", "")
            self._tool_use_id = event["toolUse"].get("toolUseId", "")
            self._tool_content = event["toolUse"]
        elif "contentEnd" in event and event["contentEnd"].get("type") == "TOOL":
            self._dispatch_tool(self._tool_name, self._tool_content, self._tool_use_id)

        self.output_queue.put_nowait(data)

    def _append_turn(self, role: str, text: str) -> None:
        """Append to transcript, merging consecutive chunks from the same speaker into one turn."""
        text = text.strip()
        if not text:
            return
        if self.transcript and self.transcript[-1]["role"] == role:
            self.transcript[-1]["text"] = f"{self.transcript[-1]['text']} {text}"
            return
        ts = (time.time() - self._session_start_time) * 1000
        self.transcript.append({"role": role, "text": text, "ts": ts})

    def _commit_assistant_text(self) -> None:
        self._append_turn("ASSISTANT", self._current_assistant_text)
        self._current_assistant_text = ""

    def _dispatch_tool(self, tool_name: str, tool_content: dict, tool_use_id: str) -> None:
        cname = str(uuid.uuid4())
        task = asyncio.create_task(self._execute_tool(tool_name, tool_content, tool_use_id, cname))
        self.pending_tool_tasks[cname] = task
        task.add_done_callback(lambda _t: self.pending_tool_tasks.pop(cname, None))

    async def _execute_tool(
        self, tool_name: str, tool_content: dict, tool_use_id: str, cname: str
    ) -> None:
        origin_stream = self._stream
        try:
            raw_input = tool_content.get("content", "{}")
            tool_input = json.loads(raw_input) if isinstance(raw_input, str) else raw_input
            result = await self.tool_handler.process_tool(tool_name, tool_input)
        except Exception as exc:
            logger.error("Tool %s execution failed: %s", tool_name, exc)
            result = {"error": f"Tool execution failed: {exc}"}
        if self._rotating or self._stream is not origin_stream:
            logger.warning("Dropping %s result: stream rotated since toolUse %s", tool_name, tool_use_id)
            return
        try:
            await self._send(ev.tool_content_start(self.prompt_name, cname, tool_use_id))
            await self._send(ev.tool_result(self.prompt_name, cname, json.dumps(result)))
            await self._send(ev.content_end(self.prompt_name, cname))
        except Exception as exc:
            logger.error("Failed to send tool result: %s", exc)

    # ------------------------------------------------------------------
    # Shutdown
    # ------------------------------------------------------------------

    async def close(self) -> None:
        """Gracefully close Bedrock stream and cancel all pending tasks (idempotent)."""
        if self._closed:
            return
        self._closed = True
        self._commit_assistant_text()  # flush an in-progress FINAL block into the transcript

        # Cancel all tasks
        for task in list(self.pending_tool_tasks.values()):
            if not task.done():
                task.cancel()
        for task in (self._response_task, self._audio_task, getattr(self, "_rotation_task", None)):
            if task and not task.done():
                task.cancel()

        # Send close sequence (best-effort) BEFORE deactivating — _send no-ops once inactive
        try:
            await self._send(ev.content_end(self.prompt_name, self.audio_content_name))
            await self._send(ev.prompt_end(self.prompt_name))
            await self._send(ev.SESSION_END)
        except Exception as exc:
            logger.warning("Error during stream close sequence: %s", exc)
        self._is_active = False

        # Always close input stream
        if self._stream:
            try:
                await self._stream.input_stream.close()
            except Exception:
                pass

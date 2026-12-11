"""Session-related Pydantic v2 schemas."""
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

MAX_TRANSCRIPT_SIZE = 1_048_576  # 1 MB — Red Team Fix #11


class SessionCreate(BaseModel):
    session_type: str  # class | playground | placement | mock_test
    class_id: UUID | None = None
    topic_id: UUID | None = None

    @field_validator("session_type")
    @classmethod
    def validate_session_type(cls, v: str) -> str:
        allowed = {"class", "playground", "placement", "mock_test"}
        if v not in allowed:
            raise ValueError(f"session_type must be one of {allowed}")
        return v


class SessionPatch(BaseModel):
    """Client PATCH payload. Only ended_at accepted; value ignored (server uses current time)."""
    ended_at: datetime | None = None

    model_config = {"extra": "ignore"}  # Ignore any extra fields sent by client


class SkillScoreCreate(BaseModel):
    skill: str  # speaking | listening | grammar | pronunciation
    score: int = Field(ge=0, le=100)
    notes: str | None = None

    @field_validator("skill")
    @classmethod
    def validate_skill(cls, v: str) -> str:
        allowed = {"speaking", "listening", "grammar", "pronunciation", "vocabulary"}
        if v not in allowed:
            raise ValueError(f"skill must be one of {allowed}")
        return v


class SessionResponse(BaseModel):
    id: UUID
    student_id: UUID
    class_id: UUID | None
    topic_id: UUID | None
    session_type: str
    started_at: datetime
    ended_at: datetime | None
    xp_awarded: int = 0

    model_config = {"from_attributes": True}


class LevelUpRequest(BaseModel):
    """Internal endpoint body — identifies student by sub, not by auth token."""
    reason: str
    evidence: dict
    student_sub: str


class ClassCompleteRequest(BaseModel):
    """Internal endpoint body for class completion — student identified by sub."""
    reason: str
    student_sub: str


class TranscriptTurn(BaseModel):
    """Single turn in a session transcript."""
    role: Literal["USER", "ASSISTANT"]
    text: str
    ts: float  # milliseconds since session start


class TranscriptIn(BaseModel):
    """Transcript envelope as stored in sessions.transcript_json: {"turns": [...]}."""
    turns: list[TranscriptTurn] = Field(default_factory=list)


class InternalSessionEnd(BaseModel):
    """Internal endpoint body for session end — WS posts transcript after close."""
    student_sub: str
    transcript: TranscriptIn


class InternalSkillScoreCreate(BaseModel):
    """Internal endpoint body for skill scores — WS posts via internal secret."""
    student_sub: str
    skill: str
    score: int = Field(ge=0, le=100)
    notes: str | None = None

    @field_validator("skill")
    @classmethod
    def validate_skill(cls, v: str) -> str:
        allowed = {"speaking", "listening", "grammar", "pronunciation", "vocabulary"}
        if v not in allowed:
            raise ValueError(f"skill must be one of {allowed}")
        return v

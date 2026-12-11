from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Database
    DATABASE_URL: str = "postgresql+asyncpg://englishai:password@localhost:5432/englishai"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # AWS
    AWS_REGION: str = "us-east-1"
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""

    # Cognito
    COGNITO_USER_POOL_ID: str = "us-east-1_XXXXXXXXX"
    COGNITO_APP_CLIENT_ID: str = ""
    COGNITO_REGION: str = "us-east-1"

    # Bedrock
    BEDROCK_MODEL_ID: str = "amazon.nova-2-sonic-v1:0"
    NOVA_ANALYSIS_MODEL_ID: str = "amazon.nova-lite-v1:0"

    # S3
    S3_BUCKET_NAME: str = ""

    # App
    ENVIRONMENT: str = "production"
    REST_PORT: int = 8000
    WS_PORT: int = 8080
    LOG_LEVEL: str = "INFO"
    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]  # .env: JSON list

    # Level-up thresholds
    LEVELUP_MIN_SESSIONS: int = 5
    LEVELUP_MIN_AVG_SCORE: int = 70
    LEVELUP_COOLDOWN_HOURS: int = 24

    # Playground XP cap
    PLAYGROUND_XP_DAILY_CAP_PCT: int = 60

    # Memory injection thresholds
    MEMORY_INJECT_MIN_CONFIDENCE: int = 60
    MEMORY_INJECT_MAX_COUNT: int = 8

    # Internal service-to-service secret (WS → REST level-up endpoint)
    INTERNAL_SECRET: str = "change-me-in-production"

    # Grammar practice XP
    GRAMMAR_BASE_XP: int = 10
    RECOMMENDED_XP_MULTIPLIER: float = 2.0

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8", "extra": "ignore"}


settings = Settings()

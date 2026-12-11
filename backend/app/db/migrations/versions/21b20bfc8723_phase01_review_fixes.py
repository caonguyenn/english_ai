"""phase01_review_fixes

Revision ID: 21b20bfc8723
Revises: aaa41ea09e9f
Create Date: 2026-12-11 02:32:22.988761

Changes:
- Add xp_ledger table with UNIQUE(source_type, source_id) for idempotent XP awards
- Add sessions.analysis_status column (nullable String(16)) for Celery pipeline state
- Dedupe skill_scores (keep latest per session+skill) then add UNIQUE constraint
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '21b20bfc8723'
down_revision: Union[str, None] = 'aaa41ea09e9f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create xp_ledger table
    op.create_table(
        'xp_ledger',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('source_type', sa.String(32), nullable=False),
        sa.Column('source_id', sa.String(64), nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('source_type', 'source_id', name='uq_xp_ledger_source')
    )
    op.create_index('ix_xp_ledger_student_id', 'xp_ledger', ['student_id'])

    # 2. Add sessions.analysis_status column
    op.add_column('sessions', sa.Column('analysis_status', sa.String(16), nullable=True))
    op.create_index('ix_sessions_analysis_status', 'sessions', ['analysis_status'])

    # 3. Dedupe skill_scores, then add unique constraint
    # Keep the latest record per (session_id, skill) pair
    op.execute("""
        DELETE FROM skill_scores
        WHERE id NOT IN (
            SELECT DISTINCT ON (session_id, skill) id
            FROM skill_scores
            ORDER BY session_id, skill, recorded_at DESC, id DESC
        )
    """)
    op.create_unique_constraint('uq_skill_scores_session_skill', 'skill_scores', ['session_id', 'skill'])


def downgrade() -> None:
    op.drop_constraint('uq_skill_scores_session_skill', 'skill_scores', type_='unique')
    op.drop_index('ix_sessions_analysis_status', table_name='sessions')
    op.drop_column('sessions', 'analysis_status')
    op.drop_index('ix_xp_ledger_student_id', table_name='xp_ledger')
    op.drop_table('xp_ledger')

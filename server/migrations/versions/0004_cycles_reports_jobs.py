"""cycles reports jobs"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "position_cycles",
        sa.Column("opening_id", sa.String(length=36), nullable=False),
        sa.Column("account_id", sa.String(length=36), nullable=False),
        sa.Column("symbol", sa.String(length=6), nullable=False),
        sa.Column("active_symbol", sa.String(length=6), nullable=True),
        sa.Column("quantity", sa.BigInteger(), nullable=False),
        sa.Column("closing_id", sa.String(length=36), nullable=True),
        sa.CheckConstraint(
            "(quantity > 0 AND active_symbol IS NOT NULL AND active_symbol = symbol AND closing_id IS NULL) OR (quantity = 0 AND active_symbol IS NULL AND closing_id IS NOT NULL)"
        ),
        sa.ForeignKeyConstraint(
            ["account_id"],
            ["accounts.id"],
        ),
        sa.ForeignKeyConstraint(
            ["closing_id"],
            ["fills.id"],
        ),
        sa.ForeignKeyConstraint(
            ["opening_id"],
            ["fills.id"],
        ),
        sa.PrimaryKeyConstraint("opening_id"),
        sa.UniqueConstraint("account_id", "active_symbol"),
        sa.UniqueConstraint("closing_id"),
    )
    op.create_table(
        "position_reports",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("session_id", sa.String(length=36), nullable=False),
        sa.Column("opening_id", sa.String(length=36), nullable=False),
        sa.Column("dataset_id", sa.String(length=64), nullable=False),
        sa.Column("rules", sa.String(length=24), nullable=False),
        sa.Column("cutoff_version", sa.Integer(), nullable=True),
        sa.Column("cutoff_seq", sa.Integer(), nullable=False),
        sa.Column("cutoff_at", sa.DateTime(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("packet", sa.JSON(), nullable=True),
        sa.Column("content", sa.JSON(), nullable=True),
        sa.Column("failure", sa.String(length=48), nullable=True),
        sa.ForeignKeyConstraint(
            ["dataset_id"],
            ["datasets.id"],
        ),
        sa.ForeignKeyConstraint(
            ["opening_id"],
            ["position_cycles.opening_id"],
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["replay_sessions.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("opening_id"),
        sa.UniqueConstraint("session_id", "cutoff_seq"),
    )
    op.create_table(
        "review_jobs",
        sa.Column("report_id", sa.String(length=36), nullable=False),
        sa.Column("due", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column("token", sa.String(length=36), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("offline", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["position_reports.id"],
        ),
        sa.PrimaryKeyConstraint("report_id"),
    )
    op.create_index("ix_review_due", "review_jobs", ["due", "report_id"], unique=False)


def downgrade():
    op.drop_index("ix_review_due", table_name="review_jobs")
    op.drop_table("review_jobs")
    op.drop_table("position_reports")
    op.drop_table("position_cycles")

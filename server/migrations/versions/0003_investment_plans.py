"""Freeze a plan at the decision bar, including gap-rejected orders."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.create_table(
        "investment_plans",
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), primary_key=True),
        sa.Column("reason", sa.String(60)),
        sa.Column("target_weight_bps", sa.Integer()),
        sa.Column("holding_bars", sa.Integer()),
        sa.Column("decision_version", sa.Integer(), nullable=False),
        sa.Column("decision_seq", sa.Integer(), nullable=False),
        sa.Column("decision_close", sa.BigInteger(), nullable=False),
    )


def downgrade():
    op.drop_table("investment_plans")

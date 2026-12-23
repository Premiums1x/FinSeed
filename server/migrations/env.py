from alembic import context

from app import models
from app.db import connect

engine = connect()
with engine.connect() as conn:
    context.configure(connection=conn, target_metadata=models.Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()

"""Buddies made in the character editor (migration _198): one row each in ``made_buddies``."""

import time
import uuid

from app.database import db
from app.models import MadeBuddy

_COLUMNS = "id, name, code, updated_at"


def _buddy(row) -> MadeBuddy:
    return MadeBuddy(id=row["id"], name=row["name"], code=row["code"], updated_at=row["updated_at"])


class MadeBuddyRepository:
    @staticmethod
    async def list() -> list[MadeBuddy]:
        """Every made buddy, oldest first (creation time, then id)."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_buddies ORDER BY created_at, rowid"
            ) as cursor:
                rows = await cursor.fetchall()
        return [_buddy(row) for row in rows]

    @staticmethod
    async def get(buddy_id: str) -> MadeBuddy | None:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_buddies WHERE id = ?", (buddy_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _buddy(row) if row else None

    @staticmethod
    async def count() -> int:
        async with db.readonly() as conn:
            async with conn.execute("SELECT COUNT(*) FROM made_buddies") as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def create(name: str, code: str) -> MadeBuddy:
        buddy_id = uuid.uuid4().hex
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO made_buddies (id, name, code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (buddy_id, name, code, now, now),
            ):
                pass
        return MadeBuddy(id=buddy_id, name=name, code=code, updated_at=now)

    @staticmethod
    async def update(buddy_id: str, name: str, code: str) -> MadeBuddy | None:
        """Replace name and code. None when there is no such buddy."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE made_buddies SET name = ?, code = ?, updated_at = ? WHERE id = ?",
                (name, code, now, buddy_id),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeBuddy(id=buddy_id, name=name, code=code, updated_at=now)

    @staticmethod
    async def delete(buddy_id: str) -> bool:
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM made_buddies WHERE id = ?", (buddy_id,)) as cursor:
                return cursor.rowcount > 0

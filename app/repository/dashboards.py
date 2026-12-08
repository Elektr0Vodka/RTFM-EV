"""User-built dashboards (migration _188): one row per dashboard in ``dashboards``.

``doc`` holds the dashboard document as JSON. NULL means "use the frontend
default layout" (the built-in My Node dashboard until it is edited, and again
after a reset). The built-in row is never deleted and keeps its name.
"""

import json
import logging
import time
import uuid

from pydantic import ValidationError

from app.database import db
from app.models import Dashboard, DashboardDoc, DashboardSummary

logger = logging.getLogger(__name__)

_SUMMARY_COLUMNS = "id, name, position, builtin, updated_at"


def _summary(row) -> DashboardSummary:
    return DashboardSummary(
        id=row["id"],
        name=row["name"],
        position=row["position"],
        builtin=row["builtin"],
        updated_at=row["updated_at"],
    )


def _parse_doc(dashboard_id: str, raw: str | None) -> DashboardDoc | None:
    if raw is None:
        return None
    try:
        return DashboardDoc.model_validate(json.loads(raw))
    except (json.JSONDecodeError, TypeError, ValidationError):
        logger.warning(
            "Stored dashboard %s document is not valid; reading it as none", dashboard_id
        )
        return None


def _dump_doc(doc: DashboardDoc) -> str:
    return json.dumps(doc.model_dump())


class DashboardRepository:
    @staticmethod
    async def get(dashboard_id: str) -> Dashboard | None:
        """One dashboard with its document. A stored doc that no longer validates reads as none."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_SUMMARY_COLUMNS}, doc FROM dashboards WHERE id = ?", (dashboard_id,)
            ) as cursor:
                row = await cursor.fetchone()
        if row is None:
            return None
        summary = _summary(row)
        return Dashboard(**summary.model_dump(), doc=_parse_doc(dashboard_id, row["doc"]))

    @staticmethod
    async def count() -> int:
        """How many dashboards exist, the built-in one included."""
        async with db.readonly() as conn:
            async with conn.execute("SELECT COUNT(*) FROM dashboards") as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def create(name: str, doc: DashboardDoc) -> Dashboard:
        """Add a dashboard at the end of the sidebar order."""
        dashboard_id = uuid.uuid4().hex
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM dashboards"
            ) as cursor:
                row = await cursor.fetchone()
            position = int(row[0]) if row else 0
            async with conn.execute(
                """
                INSERT INTO dashboards (id, name, position, builtin, doc, created_at, updated_at)
                VALUES (?, ?, ?, NULL, ?, ?, ?)
                """,
                (dashboard_id, name, position, _dump_doc(doc), now, now),
            ):
                pass
        return Dashboard(
            id=dashboard_id,
            name=name,
            position=position,
            builtin=None,
            updated_at=now,
            doc=doc,
        )

    @staticmethod
    async def update(dashboard_id: str, name: str, doc: DashboardDoc) -> Dashboard | None:
        """Replace name and document. The built-in dashboard keeps its stored name."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE dashboards
                SET name = CASE WHEN builtin IS NULL THEN ? ELSE name END,
                    doc = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (name, _dump_doc(doc), int(time.time()), dashboard_id),
            ) as cursor:
                changed = cursor.rowcount > 0
        if not changed:
            return None
        return await DashboardRepository.get(dashboard_id)

    @staticmethod
    async def delete(dashboard_id: str) -> bool:
        """Remove a user dashboard. Never removes the built-in one."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM dashboards WHERE id = ? AND builtin IS NULL", (dashboard_id,)
            ) as cursor:
                return cursor.rowcount > 0

    @staticmethod
    async def set_order(ids: list[str]) -> list[DashboardSummary]:
        """Rewrite positions to the order of ``ids`` (0, 1, 2, ...)."""
        async with db.tx() as conn:
            for position, dashboard_id in enumerate(ids):
                async with conn.execute(
                    "UPDATE dashboards SET position = ? WHERE id = ?", (position, dashboard_id)
                ):
                    pass
        return await DashboardRepository.list()

    @staticmethod
    async def reset(dashboard_id: str) -> Dashboard | None:
        """Clear the document (NULL: the frontend default layout)."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE dashboards SET doc = NULL, updated_at = ? WHERE id = ?",
                (int(time.time()), dashboard_id),
            ) as cursor:
                changed = cursor.rowcount > 0
        if not changed:
            return None
        return await DashboardRepository.get(dashboard_id)

    # Last in the class: as a class attribute, ``list`` would shadow the builtin in the
    # signatures of any method defined after it.
    @staticmethod
    async def list() -> list[DashboardSummary]:
        """Every dashboard, in sidebar order (position, then id)."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_SUMMARY_COLUMNS} FROM dashboards ORDER BY position, id"
            ) as cursor:
                rows = await cursor.fetchall()
        return [_summary(row) for row in rows]

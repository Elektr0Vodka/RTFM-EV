"""Reads the syntax tree of ``app/`` for the outbound-guard tests.

Used by ``test_outbound_paths.py`` and ``test_lan_observer_imports.py``. Places
are named ``path::function`` (no line numbers), so the known lists in those
tests only change when a path really changes. A nested function counts as the
function it is written in.
"""

from __future__ import annotations

import ast
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent
APP_DIR = REPO_DIR / "app"

# `async with <x>.<name>(...)` blocks that hold the radio lock.
LOCK_BLOCKS = frozenset({"radio_operation", "radio_session"})


def last_name(node: ast.AST) -> str:
    """``c`` for ``a.b.c`` and for ``c``; empty for anything else."""
    if isinstance(node, ast.Attribute):
        return node.attr
    return node.id if isinstance(node, ast.Name) else ""


@dataclass(eq=False)
class Module:
    path: str  # "app/radio.py"
    tree: ast.Module
    parents: dict[ast.AST, ast.AST] = field(repr=False)
    nodes: list[ast.AST] = field(repr=False)
    calls: list[ast.Call] = field(repr=False)
    # local name -> "module.name" for `from module import name`, "module" for `import module`
    imports: dict[str, str] = field(repr=False)

    @classmethod
    def from_source(cls, path: str, source: str) -> Module:
        tree = ast.parse(source)
        nodes = list(ast.walk(tree))
        module = cls(
            path=path,
            tree=tree,
            parents={child: node for node in nodes for child in ast.iter_child_nodes(node)},
            nodes=nodes,
            calls=[node for node in nodes if isinstance(node, ast.Call)],
            imports={},
        )
        for _node, target, name in module.import_statements():
            local = name.split(" as ")[-1] if name else target.split(".")[0]
            module.imports[local] = f"{target}.{name.split(' as ')[0]}" if name else target
        return module

    @property
    def dotted(self) -> str:
        """``app.services.radio_stats`` for ``app/services/radio_stats.py``."""
        return self.path.removesuffix(".py").removesuffix("/__init__").replace("/", ".")

    def import_statements(self) -> Iterator[tuple[ast.AST, str, str]]:
        """(node, module, name) of every import, relative ones resolved.

        ``name`` is empty for ``import module`` and "a as b" when renamed.
        """
        package = self.dotted if self.path.endswith("__init__.py") else _parent(self.dotted)
        for node in self.nodes:
            if isinstance(node, ast.Import):
                for alias in node.names:
                    yield node, alias.name, ""
            elif isinstance(node, ast.ImportFrom):
                target = node.module or ""
                if node.level:
                    base = package
                    for _ in range(node.level - 1):
                        base = _parent(base)
                    target = f"{base}.{target}".rstrip(".")
                for alias in node.names:
                    renamed = f"{alias.name} as {alias.asname}" if alias.asname else alias.name
                    yield node, target, renamed

    def ancestors(self, node: ast.AST) -> Iterator[ast.AST]:
        while node in self.parents:
            node = self.parents[node]
            yield node

    def place(self, node: ast.AST) -> str:
        """``path::Class.function`` around ``node``, or ``path::<module>``."""
        names: list[str] = []
        for parent in reversed(list(self.ancestors(node))):
            if isinstance(parent, ast.ClassDef):
                names.append(parent.name)
            elif isinstance(parent, ast.FunctionDef | ast.AsyncFunctionDef):
                return f"{self.path}::{'.'.join([*names, parent.name])}"
        return f"{self.path}::<module>"

    def holds_radio(self, node: ast.AST) -> bool:
        """True inside the body of an ``async with ...radio_operation(...)`` block."""
        child = node
        for parent in self.ancestors(node):
            if isinstance(parent, ast.AsyncWith) and child in parent.body:
                calls = [i.context_expr for i in parent.items]
                if any(isinstance(c, ast.Call) and last_name(c.func) in LOCK_BLOCKS for c in calls):
                    return True
            child = parent
        return False


def _parent(dotted: str) -> str:
    return dotted.rpartition(".")[0]


@lru_cache(maxsize=1)
def app_modules() -> tuple[Module, ...]:
    return tuple(
        Module.from_source(path.relative_to(REPO_DIR).as_posix(), path.read_text(encoding="utf-8"))
        for path in sorted(APP_DIR.rglob("*.py"))
    )


def radio_commands_without_lock(modules: Iterable[Module]) -> dict[str, set[str]]:
    """place -> names of the ``<x>.commands.<name>`` used there outside a lock block."""
    found: dict[str, set[str]] = {}
    for module in modules:
        for node in module.nodes:
            if (
                isinstance(node, ast.Attribute)
                and isinstance(node.value, ast.Attribute)
                and node.value.attr == "commands"
                and not module.holds_radio(node)
            ):
                found.setdefault(module.place(node), set()).add(node.attr)
    return found


def _refers_to(module: Module, node: ast.AST, dotted: str, name: str) -> bool:
    """``node`` is the function ``name`` of the module ``dotted``, by an import here."""
    if isinstance(node, ast.Attribute):
        base = node.value
        return isinstance(base, ast.Name) and module.imports.get(base.id) == dotted
    return module.imports.get(name) == f"{dotted}.{name}"


def places_that_need_the_lock(
    modules: tuple[Module, ...], start: Iterable[str], *, stop: Iterable[str] = ()
) -> dict[str, bool]:
    """Follow callers upwards: place -> whether a caller with the lock was found.

    From every place in ``start``, each function that uses it outside a lock
    block needs its own caller to hold the lock, and so on. ``stop`` holds the
    functions that take the lock themselves. ``False`` marks a function that uses
    the radio without the lock: nothing calls it, or only functions like it (a
    loop that restarts itself).
    """
    uses: dict[str, list[tuple[Module, ast.AST]]] = {}
    for module in modules:
        for node in module.nodes:
            if isinstance(node, ast.Name | ast.Attribute) and isinstance(node.ctx, ast.Load):
                uses.setdefault(last_name(node), []).append((module, node))

    unlocked_callers: dict[str, set[str]] = {}
    covered: set[str] = set()
    todo = list(start)
    while todo:
        place = todo.pop()
        if place in unlocked_callers or place in stop:
            continue
        path, _, qualified = place.partition("::")
        name = qualified.split(".")[-1]
        dotted = path.removesuffix(".py").replace("/", ".")
        is_method = "." in qualified
        unlocked_callers[place] = set()
        for module, node in uses.get(name, []):
            if not (
                (module.path == path and (is_method or isinstance(node, ast.Name)))
                or (is_method and isinstance(node, ast.Attribute) and not name.startswith("_"))
                or (not is_method and _refers_to(module, node, dotted, name))
            ):
                continue
            caller = module.place(node)
            if module.holds_radio(node) or caller in stop:
                covered.add(place)
            else:
                unlocked_callers[place].add(caller)
        todo += unlocked_callers[place]

    growing = True
    while growing:
        reached = {p for p, callers in unlocked_callers.items() if callers & covered} - covered
        covered |= reached
        growing = bool(reached)
    return {place: place in covered for place in unlocked_callers}

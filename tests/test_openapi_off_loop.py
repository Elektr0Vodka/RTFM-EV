"""/openapi.json is built off the event loop, with the same content as FastAPI's route."""

import asyncio
import time

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel
from starlette.routing import Route

from app.api_docs import register_api_docs_routes


class Item(BaseModel):
    name: str
    size: int = 0


def _app(**kwargs) -> FastAPI:
    app = FastAPI(title="t", docs_url=None, **kwargs)

    @app.get("/api/items/{item_id}", response_model=Item)
    async def get_item(item_id: int) -> Item:
        return Item(name=str(item_id))

    return app


async def _get(app: FastAPI, path: str, root_path: str = "") -> httpx.Response:
    transport = httpx.ASGITransport(app=app, root_path=root_path)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        return await client.get(path)


@pytest.mark.asyncio
async def test_content_matches_fastapi_default_route():
    plain = _app()
    from app.api_docs import install_custom_openapi

    install_custom_openapi(plain)  # FastAPI's own route, same schema builder
    ours = _app()
    register_api_docs_routes(ours)

    expected = await _get(plain, "/openapi.json")
    got = await _get(ours, "/openapi.json")
    assert got.status_code == 200
    assert got.content == expected.content
    assert got.headers["content-type"] == expected.headers["content-type"]


@pytest.mark.asyncio
async def test_root_path_server_entry_matches_fastapi():
    plain = _app()
    ours = _app()
    register_api_docs_routes(ours)
    expected = (await _get(plain, "/openapi.json", root_path="/ingress/abc")).json()
    got = (await _get(ours, "/openapi.json", root_path="/ingress/abc")).json()
    assert got["servers"] == expected["servers"] == [{"url": "/ingress/abc"}]


def test_route_replaced_in_place():
    app = _app()
    before = [getattr(r, "path", None) for r in app.router.routes]
    register_api_docs_routes(app)
    after = [getattr(r, "path", None) for r in app.router.routes]
    assert after[: len(before)] == before
    openapi_routes = [
        r for r in app.router.routes if isinstance(r, Route) and r.path == "/openapi.json"
    ]
    assert len(openapi_routes) == 1
    assert openapi_routes[0].include_in_schema is False


@pytest.mark.asyncio
async def test_schema_build_does_not_block_the_event_loop():
    app = _app()
    register_api_docs_routes(app)
    real_openapi = app.openapi
    builds = 0

    def slow_openapi():
        nonlocal builds
        if app.openapi_schema is None:
            builds += 1
            time.sleep(0.5)  # stands in for the 2.7 s build on live
        return real_openapi()

    app.openapi = slow_openapi  # type: ignore[method-assign]

    gaps: list[float] = []
    stop = asyncio.Event()

    async def ticker():
        last = time.perf_counter()
        while not stop.is_set():
            await asyncio.sleep(0.01)
            now = time.perf_counter()
            gaps.append(now - last)
            last = now

    tick = asyncio.create_task(ticker())
    responses = await asyncio.gather(*(_get(app, "/openapi.json") for _ in range(3)))
    stop.set()
    await tick
    assert all(r.status_code == 200 for r in responses)
    assert builds == 1  # concurrent first requests share one build
    assert max(gaps) < 0.25

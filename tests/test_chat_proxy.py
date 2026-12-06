from __future__ import annotations

import asyncio
import json
import logging
import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

import chat_proxy  # noqa: E402


def _make_test_config(**overrides) -> dict:
    raw = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
    base = dict(raw["proxy"])
    base["chatLimits"] = dict(raw["chatLimits"])
    base.update(overrides)
    return base


class FakeClock:
    def __init__(self, initial: float = 1000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now


def test_missing_api_key_returns_503():
    app = chat_proxy.create_app(
        proxy_config=_make_test_config(),
        api_key="",
        system_instruction="Test prompt",
    )
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json() == {"status": "degraded", "hasKey": False}

        resp = client.post("/v1/chat", json={"message": "Hello"})
        assert resp.status_code == 503


def test_origin_and_deep_referer_enforcement():
    transport = httpx.MockTransport(
        lambda req: httpx.Response(
            200,
            text='data: {"candidates":[{"content":{"parts":[{"text":"Hi"},{"text":" there"}]}}]}\n\ndata: [DONE]\n',
        )
    )
    app = chat_proxy.create_app(
        proxy_config=_make_test_config(),
        api_key="test-key",
        system_instruction="Test prompt",
        http_transport=transport,
    )
    with TestClient(app) as client:
        bad = client.post(
            "/v1/chat",
            headers={"Origin": "https://evil.example"},
            json={"message": "Hello"},
        )
        assert bad.status_code == 403

        good = client.post(
            "/v1/chat",
            headers={"Origin": "https://tdeak67.com"},
            json={"message": "Hello"},
        )
        assert good.status_code == 200
        assert "application/x-ndjson" in good.headers["content-type"]
        good_frames = [json.loads(line) for line in good.text.strip().splitlines() if line.strip()]
        assert "".join(frame.get("t", "") for frame in good_frames) == "Hi there"

        deep_referer = client.post(
            "/v1/chat",
            headers={"Referer": "https://tdeak67.com/impressum.html"},
            json={"message": "Hello"},
        )
        assert deep_referer.status_code == 200
        deep_frames = [json.loads(line) for line in deep_referer.text.strip().splitlines() if line.strip()]
        assert "".join(frame.get("t", "") for frame in deep_frames) == "Hi there"


def test_malformed_payloads_return_400_not_500():
    cfg = _make_test_config()
    cfg["chatLimits"] = {
        **cfg["chatLimits"],
        "burstMax": 20,
        "sustainedMax": 20,
    }
    cfg["rateLimit"] = {
        **cfg["rateLimit"],
        "perIpDailyCap": 50,
    }
    app = chat_proxy.create_app(
        proxy_config=cfg,
        api_key="test-key",
        system_instruction="Test prompt",
    )
    with TestClient(app) as client:
        assert client.post("/v1/chat", content="not-json").status_code == 400
        assert client.post("/v1/chat", json=["not-a-dict"]).status_code == 400
        assert client.post("/v1/chat", json={"message": "   "}).status_code == 400
        assert client.post("/v1/chat", json={"message": "x" * 1501}).status_code == 400
        assert client.post("/v1/chat", json={"message": "ok", "conversation": "bad"}).status_code == 400
        assert client.post("/v1/chat", json={"message": "ok", "conversation": ["bad"]}).status_code == 400


def test_upstream_error_returns_502_and_does_not_leak_raw_body():
    transport = httpx.MockTransport(
        lambda req: httpx.Response(403, text="SECRET_UPSTREAM_INTERNAL_DETAILS_XYZ")
    )
    app = chat_proxy.create_app(
        proxy_config=_make_test_config(),
        api_key="test-key",
        system_instruction="Test prompt",
        http_transport=transport,
    )
    with TestClient(app) as client:
        resp = client.post("/v1/chat", json={"message": "Hello"})
        assert resp.status_code == 502
        assert "SECRET_UPSTREAM_INTERNAL_DETAILS_XYZ" not in resp.text
        assert app.state.concurrency_sem._value == _make_test_config()["globalLimits"]["maxConcurrentRequests"]


def test_rate_limiter_evicts_expired_and_caps_ips():
    clock = FakeClock(100.0)
    limiter = chat_proxy.RateLimiter(
        burst_max=2,
        burst_window_s=10,
        sustained_max=5,
        sustained_window_s=60,
        per_ip_daily_cap=10,
        ttl_s=30,
        max_tracked_ips=2,
        daily_request_cap=3,
        clock=clock,
        utc_day_fn=lambda: "2026-12-06",
    )
    app = chat_proxy.create_app(
        proxy_config=_make_test_config(),
        api_key="test-key",
        system_instruction="Test prompt",
        rate_limiter=limiter,
        http_transport=httpx.MockTransport(
            lambda req: httpx.Response(200, text="data: [DONE]\n")
        ),
    )
    with TestClient(app) as client:
        assert client.post("/v1/chat", json={"message": "1"}).status_code == 200
        assert client.post("/v1/chat", json={"message": "2"}).status_code == 200
        assert client.post("/v1/chat", json={"message": "3"}).status_code == 429

        clock.now += 15.0
        assert client.post("/v1/chat", json={"message": "4"}).status_code == 200
        resp = client.post("/v1/chat", json={"message": "5"})
        assert resp.status_code == 429
        assert "daily quota" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_per_ip_daily_cap_and_80_percent_warning(caplog):
    clock = FakeClock(100.0)
    limiter = chat_proxy.RateLimiter(
        burst_max=10,
        burst_window_s=10,
        sustained_max=10,
        sustained_window_s=60,
        per_ip_daily_cap=2,
        ttl_s=600,
        max_tracked_ips=100,
        daily_request_cap=5,
        alert_threshold_ratio=0.8,
        clock=clock,
        utc_day_fn=lambda: "2026-12-06",
    )
    with caplog.at_level(logging.WARNING, logger="tdeak67.chat_proxy"):
        assert (await limiter.check_and_consume("1.1.1.1"))[0] is True
        assert (await limiter.check_and_consume("1.1.1.1"))[0] is True
        ok, _, reason = await limiter.check_and_consume("1.1.1.1")
        assert ok is False
        assert "per-IP daily quota" in reason

        assert (await limiter.check_and_consume("2.2.2.2"))[0] is True
        assert (await limiter.check_and_consume("2.2.2.2"))[0] is True
        assert (await limiter.check_and_consume("3.3.3.3"))[0] is True

    warnings = [r for r in caplog.records if "Global chat proxy quota reached" in r.message]
    assert len(warnings) == 1


@pytest.mark.asyncio
async def test_concurrency_overload_returns_503_and_early_disconnect_releases_semaphore():
    started = asyncio.Event()
    release = asyncio.Event()

    class BlockingTransport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            started.set()
            await release.wait()
            return httpx.Response(200, text="data: [DONE]\n")

    cfg = _make_test_config()
    cfg["globalLimits"] = {**cfg["globalLimits"], "maxConcurrentRequests": 1}
    app = chat_proxy.create_app(
        proxy_config=cfg,
        api_key="test-key",
        system_instruction="Test prompt",
        http_transport=BlockingTransport(),
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            first_task = asyncio.create_task(client.post("/v1/chat", json={"message": "first"}))
            await started.wait()

            second = await client.post("/v1/chat", json={"message": "second"})
            assert second.status_code == 503
            assert "busy" in second.json()["detail"]

            release.set()
            first = await first_task
            assert first.status_code == 200
            assert app.state.concurrency_sem._value == 1

            # Simulate closing stream immediately without reading body
            async with client.stream("POST", "/v1/chat", json={"message": "abort-early"}) as sresp:
                assert sresp.status_code == 200
            assert app.state.concurrency_sem._value == 1


@pytest.mark.asyncio
async def test_rate_limiter_lru_and_ttl_eviction():
    clock = FakeClock(0.0)
    limiter = chat_proxy.RateLimiter(
        burst_max=5,
        burst_window_s=10,
        sustained_max=10,
        sustained_window_s=60,
        per_ip_daily_cap=20,
        ttl_s=20,
        max_tracked_ips=2,
        daily_request_cap=100,
        clock=clock,
    )
    await limiter.check_and_consume("ip1")
    clock.now = 5.0
    await limiter.check_and_consume("ip2")
    clock.now = 10.0
    await limiter.check_and_consume("ip3")
    assert len(limiter._buckets) == 2
    assert "ip1" not in limiter._buckets

    clock.now = 40.0
    await limiter.check_and_consume("ip4")
    assert list(limiter._buckets.keys()) == ["ip4"]


def test_mid_stream_error_emits_ndjson_error_frame_and_releases_semaphore():
    class FailingMidStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b'data: {"candidates":[{"content":{"parts":[{"text":"Start"}]}}]}\n\n'
            raise RuntimeError("simulated mid-stream disconnect")

    class MidStreamTransport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, stream=FailingMidStream())

    cfg = _make_test_config()
    app = chat_proxy.create_app(
        proxy_config=cfg,
        api_key="test-key",
        system_instruction="Test prompt",
        http_transport=MidStreamTransport(),
    )
    with TestClient(app) as client:
        resp = client.post("/v1/chat", json={"message": "Hello"})
        assert resp.status_code == 200
        frames = [json.loads(line) for line in resp.text.strip().splitlines() if line.strip()]
        assert frames[0] == {"t": "Start"}
        assert "error" in frames[1]
        assert app.state.concurrency_sem._value == cfg["globalLimits"]["maxConcurrentRequests"]

"""Secure Gemini proxy for tdeak67.com AI chat.

Operational parameters live in ../config.json ("proxy" and "chatLimits" sections),
while sensitive credentials (API_KEY / GEMINI_API_KEY) live in the environment.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

logger = logging.getLogger("tdeak67.chat_proxy")
if not logger.handlers:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR.parent / "config.json"


def load_proxy_config(config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    """Load and validate required proxy + shared chatLimits settings from config.json."""
    if not config_path.is_file():
        raise RuntimeError(f"Missing required config file: {config_path}")
    raw = json.loads(config_path.read_text(encoding="utf-8"))
    proxy = raw.get("proxy")
    limits = raw.get("chatLimits")
    if not isinstance(proxy, dict):
        raise RuntimeError("config.json is missing required 'proxy' section.")
    if not isinstance(limits, dict):
        raise RuntimeError("config.json is missing required 'chatLimits' section.")

    for key in (
        "bindHost",
        "allowedOrigins",
        "defaultModel",
        "geminiApiBaseUrl",
        "defaultReferer",
        "defaultPort",
        "temperature",
        "systemPromptFile",
        "rateLimit",
        "globalLimits",
        "timeoutsSeconds",
    ):
        if key not in proxy:
            raise RuntimeError(f"config.json proxy section is missing required key: {key}")

    for key in (
        "maxPromptChars",
        "maxContextMessages",
        "burstMax",
        "burstWindowSeconds",
        "sustainedMax",
        "sustainedWindowSeconds",
    ):
        if key not in limits:
            raise RuntimeError(f"config.json chatLimits section is missing required key: {key}")

    for sub_key in ("perIpDailyCap", "bucketTtlSeconds", "maxTrackedIps"):
        if sub_key not in proxy["rateLimit"]:
            raise RuntimeError(f"config.json proxy.rateLimit is missing required key: {sub_key}")

    for sub_key in ("dailyRequestCap", "alertThresholdRatio", "maxConcurrentRequests"):
        if sub_key not in proxy["globalLimits"]:
            raise RuntimeError(f"config.json proxy.globalLimits is missing required key: {sub_key}")

    merged = dict(proxy)
    merged["chatLimits"] = dict(limits)
    return merged


def load_system_instruction(prompt_path: Path) -> str:
    """Load the generated system prompt; fail fast if missing or empty."""
    if not prompt_path.is_file():
        raise RuntimeError(
            f"Missing required system prompt file: {prompt_path}. "
            "Run 'npm run generate:derived' first."
        )
    text = prompt_path.read_text(encoding="utf-8").strip()
    if not text:
        raise RuntimeError(f"System prompt file is empty: {prompt_path}")
    return text


def _extract_origin(header_value: str) -> str:
    """Normalize an Origin or Referer header to its scheme://host[:port] origin."""
    raw = (header_value or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    return raw.rstrip("/").lower()


class RateLimiter:
    """TTL-evicting per-IP token bucket + per-IP daily quota + global daily quota."""

    def __init__(
        self,
        *,
        burst_max: int,
        burst_window_s: int,
        sustained_max: int,
        sustained_window_s: int,
        per_ip_daily_cap: int,
        ttl_s: int,
        max_tracked_ips: int,
        daily_request_cap: int,
        alert_threshold_ratio: float = 0.8,
        clock: Callable[[], float] = time.monotonic,
        utc_day_fn: Callable[[], str] | None = None,
    ) -> None:
        self.burst_max = float(burst_max)
        self.burst_rate = float(burst_max) / float(burst_window_s)
        self.sustained_max = float(sustained_max)
        self.sustained_rate = float(sustained_max) / float(sustained_window_s)
        self.per_ip_daily_cap = int(per_ip_daily_cap)
        self.ttl_s = float(ttl_s)
        self.max_tracked_ips = int(max_tracked_ips)
        self.daily_request_cap = int(daily_request_cap)
        self.alert_threshold_ratio = float(alert_threshold_ratio)
        self.clock = clock
        self.utc_day_fn = utc_day_fn or (lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d"))

        self._buckets: dict[str, dict[str, Any]] = {}
        self._lock = asyncio.Lock()
        self._current_day = self.utc_day_fn()
        self._daily_count = 0
        self._alerted_today = False

    def _evict_stale(self, now: float) -> None:
        expired = [ip for ip, b in self._buckets.items() if (now - b["last_seen"]) > self.ttl_s]
        for ip in expired:
            del self._buckets[ip]
        while len(self._buckets) >= self.max_tracked_ips and self._buckets:
            oldest_ip = min(self._buckets, key=lambda k: self._buckets[k]["last_seen"])
            del self._buckets[oldest_ip]

    async def check_and_consume(self, ip: str) -> tuple[bool, int, str]:
        """Return (allowed, retry_after_seconds, reason)."""
        now = self.clock()
        today = self.utc_day_fn()

        async with self._lock:
            if today != self._current_day:
                self._current_day = today
                self._daily_count = 0
                self._alerted_today = False

            if self._daily_count >= self.daily_request_cap:
                return False, 60, "daily quota reached"

            self._evict_stale(now)

            b = self._buckets.get(ip)
            if b is None:
                b = {
                    "burst": {"t": self.burst_max, "last": now},
                    "sust": {"t": self.sustained_max, "last": now},
                    "day": today,
                    "day_count": 0,
                    "last_seen": now,
                }
            else:
                b["last_seen"] = now
                if b.get("day") != today:
                    b["day"] = today
                    b["day_count"] = 0

            if b["day_count"] >= self.per_ip_daily_cap:
                self._buckets[ip] = b
                return False, 3600, "per-IP daily quota reached"

            for slot_name, rate, cap in (
                ("burst", self.burst_rate, self.burst_max),
                ("sust", self.sustained_rate, self.sustained_max),
            ):
                slot = b[slot_name]
                slot["t"] = min(cap, slot["t"] + (now - slot["last"]) * rate)
                slot["last"] = now

            if b["burst"]["t"] >= 1.0 and b["sust"]["t"] >= 1.0:
                b["burst"]["t"] -= 1.0
                b["sust"]["t"] -= 1.0
                b["day_count"] += 1
                self._buckets[ip] = b
                self._daily_count += 1

                if (
                    not self._alerted_today
                    and self.daily_request_cap > 0
                    and (self._daily_count / float(self.daily_request_cap)) >= self.alert_threshold_ratio
                ):
                    self._alerted_today = True
                    logger.warning(
                        "Global chat proxy quota reached %s/%s requests for %s",
                        self._daily_count,
                        self.daily_request_cap,
                        today,
                    )

                return True, 0, ""

            self._buckets[ip] = b
            wait = 0.0
            for slot_name, rate in (("burst", self.burst_rate), ("sust", self.sustained_rate)):
                deficit = 1.0 - b[slot_name]["t"]
                if deficit > 0:
                    wait = max(wait, deficit / rate)
            retry_s = max(1, int(wait))
            return False, retry_s, f"rate limited, retry in {retry_s}s"


def create_app(
    *,
    proxy_config: dict[str, Any] | None = None,
    api_key: str | None = None,
    system_instruction: str | None = None,
    http_transport: httpx.AsyncBaseTransport | None = None,
    rate_limiter: RateLimiter | None = None,
) -> FastAPI:
    cfg = proxy_config if proxy_config is not None else load_proxy_config()
    limits = cfg["chatLimits"]
    resolved_api_key = (
        api_key
        if api_key is not None
        else (os.environ.get("API_KEY") or os.environ.get("GEMINI_API_KEY") or "").strip()
    )
    prompt_file = BASE_DIR / str(cfg["systemPromptFile"])
    resolved_instruction = (
        system_instruction if system_instruction is not None else load_system_instruction(prompt_file)
    )

    model = (os.environ.get("GEMINI_MODEL") or str(cfg["defaultModel"])).strip()
    api_base = str(cfg["geminiApiBaseUrl"]).rstrip("/")
    gemini_url = f"{api_base}/{model}:streamGenerateContent?alt=sse"
    gemini_referer = (os.environ.get("GEMINI_REFERER") or str(cfg["defaultReferer"])).strip()

    allowed_origins = set(cfg["allowedOrigins"])
    public_base = (os.environ.get("PUBLIC_BASE_URL") or "").strip()
    if public_base:
        allowed_origins.add(public_base)
    normalized_origins = {_extract_origin(o) for o in allowed_origins if o}

    max_prompt_chars = int(limits["maxPromptChars"])
    max_context_messages = int(limits["maxContextMessages"])
    temperature = float(cfg["temperature"])

    rl_cfg = cfg["rateLimit"]
    gl_cfg = cfg["globalLimits"]
    to_cfg = cfg["timeoutsSeconds"]

    limiter = rate_limiter or RateLimiter(
        burst_max=int(limits["burstMax"]),
        burst_window_s=int(limits["burstWindowSeconds"]),
        sustained_max=int(limits["sustainedMax"]),
        sustained_window_s=int(limits["sustainedWindowSeconds"]),
        per_ip_daily_cap=int(rl_cfg["perIpDailyCap"]),
        ttl_s=int(rl_cfg["bucketTtlSeconds"]),
        max_tracked_ips=int(rl_cfg["maxTrackedIps"]),
        daily_request_cap=int(gl_cfg["dailyRequestCap"]),
        alert_threshold_ratio=float(gl_cfg["alertThresholdRatio"]),
    )
    concurrency_sem = asyncio.Semaphore(int(gl_cfg["maxConcurrentRequests"]))

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        timeout = httpx.Timeout(
            connect=float(to_cfg["connect"]),
            read=float(to_cfg["read"]),
            write=float(to_cfg["write"]),
            pool=float(to_cfg["pool"]),
        )
        client_kwargs: dict[str, Any] = {"timeout": timeout}
        if http_transport is not None:
            client_kwargs["transport"] = http_transport
        application.state.http_client = httpx.AsyncClient(**client_kwargs)
        try:
            yield
        finally:
            await application.state.http_client.aclose()

    application = FastAPI(
        title="tdeak67 chat proxy",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    application.state.rate_limiter = limiter
    application.state.concurrency_sem = concurrency_sem

    application.add_middleware(
        CORSMiddleware,
        allow_origins=sorted(normalized_origins),
        allow_methods=["POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    def _check_origin(request: Request) -> bool:
        raw_header = request.headers.get("origin") or request.headers.get("referer") or ""
        if not raw_header:
            return True
        return _extract_origin(raw_header) in normalized_origins

    @application.post("/v1/chat")
    async def chat(request: Request):
        client_ip = request.client.host if request.client else "unknown"
        if not _check_origin(request):
            raise HTTPException(status_code=403, detail="origin not allowed")

        if not resolved_api_key:
            logger.error("Chat request rejected: Gemini API key is not configured.")
            raise HTTPException(status_code=503, detail="chat service is not configured")

        allowed, _wait, reason = await limiter.check_and_consume(client_ip)
        if not allowed:
            raise HTTPException(status_code=429, detail=reason)

        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="invalid JSON")

        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="request body must be a JSON object")

        raw_message = body.get("message")
        if not isinstance(raw_message, str):
            raise HTTPException(status_code=400, detail="message must be a string")

        prompt = raw_message.strip()
        if not prompt:
            raise HTTPException(status_code=400, detail="empty message")
        if len(prompt) > max_prompt_chars:
            raise HTTPException(status_code=400, detail="message too long")

        conversation = body.get("conversation", [])
        if conversation is None:
            conversation = []
        if not isinstance(conversation, list):
            raise HTTPException(status_code=400, detail="conversation must be an array")
        if len(conversation) > max_context_messages:
            conversation = conversation[-max_context_messages:]

        contents = []
        for turn in conversation:
            if not isinstance(turn, dict):
                raise HTTPException(status_code=400, detail="conversation entries must be objects")
            role = turn.get("role")
            text = turn.get("text")
            if role in ("user", "model") and isinstance(text, str) and text.strip():
                contents.append(
                    {
                        "role": "model" if role == "model" else "user",
                        "parts": [{"text": text[:max_prompt_chars]}],
                    }
                )
        contents.append({"role": "user", "parts": [{"text": prompt}]})

        payload = {
            "contents": contents,
            "systemInstruction": {"parts": [{"text": resolved_instruction}]},
            "generationConfig": {"temperature": temperature},
        }
        headers = {
            "x-goog-api-key": resolved_api_key,
            "Content-Type": "application/json",
            "Referer": gemini_referer,
        }

        try:
            await asyncio.wait_for(concurrency_sem.acquire(), timeout=0.05)
        except TimeoutError:
            raise HTTPException(status_code=503, detail="chat service busy, please retry")

        released = False
        stream_closed = False
        client: httpx.AsyncClient = request.app.state.http_client
        stream_cm = client.stream("POST", gemini_url, json=payload, headers=headers)

        def release_once() -> None:
            nonlocal released
            if not released:
                released = True
                concurrency_sem.release()

        async def close_stream_once() -> None:
            nonlocal stream_closed
            if not stream_closed:
                stream_closed = True
                try:
                    await stream_cm.__aexit__(None, None, None)
                except Exception as exc:  # noqa: BLE001
                    logger.debug("Error closing upstream stream: %s", type(exc).__name__, exc_info=exc)

        async def cleanup_once() -> None:
            await close_stream_once()
            release_once()

        try:
            resp = await stream_cm.__aenter__()
        except Exception as exc:  # noqa: BLE001
            logger.exception("Upstream connection failed: %s", type(exc).__name__)
            release_once()
            raise HTTPException(status_code=502, detail="AI service unreachable")

        if resp.status_code != 200:
            detail = await resp.aread()
            logger.error(
                "Upstream Gemini HTTP %s: %s",
                resp.status_code,
                detail[:300].decode(errors="replace"),
            )
            await cleanup_once()
            raise HTTPException(status_code=502, detail="AI service returned an error")

        async def gen():
            try:
                async for line in resp.aiter_lines():
                    if line.startswith("data: "):
                        data = line[6:]
                        if data.strip() == "[DONE]":
                            break
                        try:
                            obj = json.loads(data)
                            parts = obj["candidates"][0]["content"]["parts"]
                            text = "".join(
                                part.get("text", "")
                                for part in parts
                                if isinstance(part, dict)
                            )
                            if text:
                                yield json.dumps({"t": text}, ensure_ascii=False) + "\n"
                        except (json.JSONDecodeError, KeyError, IndexError, AttributeError, TypeError) as exc:
                            logger.warning("Skipped malformed SSE chunk: %s", type(exc).__name__)
                            continue
            except Exception as exc:  # noqa: BLE001
                logger.exception("Upstream streaming interrupted: %s", type(exc).__name__)
                yield (
                    json.dumps(
                        {"error": "The AI stream was interrupted. Please try again."},
                        ensure_ascii=False,
                    )
                    + "\n"
                )
            finally:
                await cleanup_once()

        return StreamingResponse(
            gen(),
            media_type="application/x-ndjson",
            background=BackgroundTask(cleanup_once),
        )

    @application.get("/health")
    async def health():
        return {"status": "ok" if resolved_api_key else "degraded", "hasKey": bool(resolved_api_key)}

    return application


app = create_app()


if __name__ == "__main__":
    cfg = load_proxy_config()
    if not (os.environ.get("API_KEY") or os.environ.get("GEMINI_API_KEY")):
        logger.critical("Missing API_KEY / GEMINI_API_KEY in environment; refusing to start.")
        sys.exit(1)
    port = int(os.environ.get("PROXY_PORT") or cfg["defaultPort"])
    host = str(cfg["bindHost"])
    uvicorn.run(app, host=host, port=port, workers=1)

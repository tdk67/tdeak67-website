# Architecture Reference (`tdeak67.com`)

## 1. Single Source of Truth & Build Pipeline

| Source File | Consumers |
|---|---|
| `public/profile-data.json` | React UI (`constants.ts`), `scripts/generate-derived.mjs`, `vite.config.ts` (`portfolioDataPlugin`), `public/portfolio-store.js` |
| `public/projects.json` | React UI (`ProjectsSection.tsx`, `constants.ts`), `scripts/generate-derived.mjs`, `vite.config.ts`, `public/portfolio-store.js` |
| `config.json` | Site metadata (`site.*`), Frontend (`ChatWidget.tsx`, `useChatRateLimit.ts`, `geminiService.ts`), Backend (`server/chat_proxy.py`), CLI (`scripts/manage-site.js`) |
| `agentic/tdeak67_portfolio.hocon` | `scripts/build-network.mjs` → `public/tdeak67_portfolio.network.json` |

### Fail-Fast & Atomicity Rules
- `vite.config.ts` throws immediately if `config.json`, `public/profile-data.json`, or `public/projects.json` is missing any required field (zero hard-coded fallback values), and HTML-escapes all interpolated text and JSON-LD.
- `scripts/generate-derived.mjs` generates `public/llms.txt`, `server/system_prompt.txt`, `public/impressum.html`, `public/datenschutz.html`, `public/robots.txt`, and `public/sitemap.xml` using atomic temp-file writes, and validates generated content against `BANNED_UNVERIFIED_TERMS` as a safety net.
- `scripts/manage-site.js cv` merges parsed CV sections by key (preserving curated fields like `highlightBadge`, `verifyUrl`, and certification IDs), validates all derived outputs in memory via `buildAllDerived()` before writing anything to disk, and supports `--dry-run`.
- `server/chat_proxy.py` fails fast at startup if `config.json`, `server/system_prompt.txt`, or `API_KEY` is missing, and returns HTTP `503` if invoked without a key or when concurrency capacity is full.

---

## 2. Dual AI Interaction Paths

1. **Default Site-Proxied Chat (`ChatWidget` → `/api/chat` → `server/chat_proxy.py`)**:
   - No visitor API key required.
   - Browser posts `{ message, conversation }` to `/api/chat`.
   - Host nginx enforces `limit_req` (`6r/m`, `burst=3`), then proxies to `127.0.0.1:8020/v1/chat`.
   - `chat_proxy.py` validates payload structure, checks browser `Origin`/`Referer` (comparing parsed origins so deep pages like `/impressum.html` pass), applies a TTL-evicting per-IP token bucket + per-IP daily quota (`30/day`) + global daily quota (`500/day`, logging a warning once at 80%), acquires the concurrency semaphore up front (returning HTTP `503` if busy, released deterministically via Starlette `BackgroundTask`), returns HTTP `502` on upstream pre-stream errors, and streams multi-part Gemini SSE chunks through a shared `httpx.AsyncClient`. Accepted trade-off: single-process in-memory rate limits reset on restart, and 17 IPs × 30 req/day can exhaust the 500/day global quota.

2. **Open Agentic Web Two-Agent Runtime (Headless BYOK-Only in `ChatWidget`)**:
   - Triggered inside the floating `ChatWidget` popup when the visitor enables BYOK in **⚙ Settings** (`components/ByokSettingsPanel.tsx` + `services/byokService.ts`). There is no publisher-funded default router for the Neuro SAN network (BYOK-only conformance under MVP Spec §4).
   - Validates the visitor's API key (including OpenRouter `/auth/key` and Otari `otk_v1_eu_` EU gateway routing) and ranks top provider models via `config.json` `byok` rules.
   - Dynamically imports `Engine` and `TraceBus` from `/runtime/index.js`, attaches fail-closed headless hooks (`onConsent` declines external peers, `onLinkRequired` returns `null`), loads `public/agent-manifest.json` and `public/tdeak67_portfolio.network.json`, and streams `portfolio_concierge` → `evidence_specialist` grounded directly in `public/site-actions.js` (`get_profile_summary`, `list_projects`, `get_experience_and_skills`, `get_contact_and_links`, `navigate_to_section`) with zero duplicated tool implementations.
   - Visitor BYOK keys are stored only in browser `localStorage` and sent directly to the visitor's chosen router (`Otari`, `OpenRouter`, `OpenAI`, or a custom HTTPS OpenAI-compatible endpoint). Nothing exposes `engine`, `trace`, or `byokKey` on `window`.
   - Both agents declare empty `allow.to_downstream.sly_data` and `allow.to_upstream.sly_data` lists (deny-by-default private context).
   - `public/bridge/action-bridge.html` is published separately with `frame-ancestors *` for external peer agentic sites (not used by the headless same-origin runner).

---

## 3. Security & Privacy Boundaries

- **Header Ownership**: Host nginx (`deploy/nginx-tdeak67.com.conf`) performs TLS termination and `/api/chat` rate-limiting without adding duplicate security headers. The Dockerized nginx (`nginx-docker.conf`) owns HSTS, `X-Frame-Options` (omitted on `/bridge/`), `X-Content-Type-Options`, `Referrer-Policy`, and `Content-Security-Policy` via `/etc/nginx/snippets/security-headers.conf`.
- **CSP Trade-Off (`connect-src 'self' https:`)**: `script-src 'self'` remains strict and zero third-party scripts are permitted, while `connect-src 'self' https:` deliberately permits visitors to connect to any custom HTTPS OpenAI-compatible BYOK router or cross-origin Open Agentic Web peer site without hitting silent CSP blocks.
- **Sandbox Worker CSP**: `/runtime/sandbox-worker.js` is served with `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none';` so untrusted coded tools cannot access the network or `eval`.
- **Self-Hosted Fonts & Zero Tracking**: All 4 font families (`IBM Plex Sans`, `Familjen Grotesk`, `Caveat`, `JetBrains Mono`) are bundled via `@fontsource/*`; no requests go to `fonts.googleapis.com` or Google Analytics. Generated `/impressum.html` and `/datenschutz.html` satisfy § 5 DDG and GDPR Art. 13 disclosure obligations.

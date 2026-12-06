# Tamas Deak — Personal Portfolio & Open Agentic Web Site (`tdeak67.com`)

Personal portfolio for **Tamas Deak**, Senior Solution Consultant & Agentic AI Engineer. Publishes Open Agentic Web (Profile 0.3) artifacts; the two-agent network runs in the browser with the visitor's own API key (BYOK), and loading external peer networks is disabled (closed peer policy). The site presents verified career history, projects, technical skills, and certifications, and exposes both:

1. A **server-proxied Gemini chat widget** (zero inference key on the client).
2. A **built-in BYOK ⚙ Settings mode inside the same chat popup**, which validates the visitor's API key, loads ranked models from the provider, and runs the declarative two-agent Open Agentic Web `Engine` headlessly in the browser.

---

## Architecture Overview

All content and runtime settings flow from three single-source-of-truth files (`public/profile-data.json`, `public/projects.json`, `config.json`):

```text
  public/profile-data.json + public/projects.json + config.json
        │
        ├──▶ scripts/generate-derived.mjs ──▶ public/llms.txt
        │                                 ──▶ server/system_prompt.txt
        │                                 ──▶ public/impressum.html, public/datenschutz.html
        │                                 ──▶ public/robots.txt, public/sitemap.xml
        ├──▶ vite.config.ts (build hook)  ──▶ index.html (JSON-LD, meta, pre-rendered static HTML inside #root)
        ├──▶ React SPA (App, Projects, Experience, Skills, ChatWidget + ByokSettingsPanel)
        │         │
        │         ├── Default: POST /api/chat ──▶ Host Nginx (limit_req) ──▶ server/chat_proxy.py ──▶ Gemini API
        │         └── BYOK (⚙ Settings): services/byokService.ts ──▶ /runtime/index.js (headless Engine)
        │                   ├── agentic/tdeak67_portfolio.hocon ──▶ public/tdeak67_portfolio.network.json
        │                   ├── public/site-actions.js ──▶ public/portfolio-store.js ──▶ JSON data
        │                   └── Visitor BYOK router (Otari / OpenRouter / OpenAI / custom HTTPS)
        │
        └──▶ External Peer Sites (optional CORS bridge):
                  └── public/bridge/action-bridge.html + bridge-actions.js (cross-origin iframe)
```

See [docs/architecture.md](docs/architecture.md) for full details on security boundaries, CSP headers, and Open Agentic Web conformance.

---

## Key Features

- **Single Source of Truth**: Profile, experiences, skills, and certifications live in `public/profile-data.json`; projects live in `public/projects.json`; site URLs, legal metadata, client/proxy/CLI parameters live in `config.json`.
- **Auto-Synced Agent, Legal & SEO Artifacts**: `npm run prebuild` validates and generates `public/llms.txt`, `server/system_prompt.txt`, `public/impressum.html`, `public/datenschutz.html`, `public/robots.txt`, and `public/sitemap.xml`, validates `public/tdeak67_portfolio.network.json`, and `vite.config.ts` injects Schema.org JSON-LD, meta tags, and pre-rendered static HTML inside `#root` in `dist/index.html` with zero silent fallbacks.
- **Two-Agent Open Agentic Web Runtime (Headless BYOK-Only inside `ChatWidget`)**: Enabling BYOK in the chat popup's **⚙ Settings** panel validates your key, ranks provider models (`config.json` `byok`), and executes `portfolio_concierge` → `evidence_specialist` headlessly via `/runtime/index.js`, grounded directly in `public/site-actions.js` (zero duplicated tool logic). Note: the declarative network requires a visitor BYOK key (no publisher-funded default router for the network); `/bridge/action-bridge.html` is published separately for external peer agentic sites.
- **Hardened Server-Side Chat Proxy (`server/chat_proxy.py`)**: Holds the Gemini API key in `.env`, pools connections via a shared `httpx.AsyncClient`, enforces CORS/Origin rules for browser callers, applies a TTL-evicting per-IP token bucket + per-IP daily cap (`30/day`) + global daily quota (`500/day` with 80% warning logs), returns HTTP `502` on upstream failures (without leaking error bodies) and HTTP `503` immediately when concurrency capacity is full (released cleanly via `BackgroundTask`). Accepted trade-off: the single-process in-memory limiter resets on restart, and 17 distinct IPs reaching 30 req/day can exhaust the 500/day global quota.
- **Privacy, Self-Hosted Fonts & German Legal Compliance**: Self-hosts Latin/Latin-Ext subsets of all 4 `@fontsource` font families (zero requests to `fonts.googleapis.com`), loads no Google Analytics or tracking cookies, and generates `/impressum.html` (§ 5 DDG) and `/datenschutz.html` (GDPR / DSGVO, naming hosting, log retention, BYOK popup providers, and Google Gemini API Art. 44 ff. transfer basis).
- **Accessibility & Dark Mode**: WCAG 2.1 AA checked with Playwright + axe-core in both light and dark modes across the main page, chat conversation view, BYOK settings panel, and legal pages, with persistent dark chrome surfaces, keyboard focus retention during streaming/rate-limit, and `prefers-reduced-motion` support.

---

## Environment Variables

Secrets live **only** in `.env` (never committed; see `.env.example`):

| Variable | Required | Purpose |
|---|---|---|
| `API_KEY` or `GEMINI_API_KEY` | Yes (proxy & `manage cv`) | Google Gemini API key used by `server/chat_proxy.py` and `scripts/manage-site.js cv`. |
| `GEMINI_MODEL` | No | Overrides `proxy.defaultModel` from `config.json`. |
| `GEMINI_REFERER` | No | Overrides `proxy.defaultReferer` from `config.json`. |
| `PROXY_PORT` | No | Overrides `proxy.defaultPort` from `config.json` (default `8020`). |
| `PUBLIC_BASE_URL` | No | Additional allowed origin appended to `proxy.allowedOrigins`. |

---

## Local Development & Testing

### Prerequisites
- Node.js 22+
- Python 3.12+ (for `server/chat_proxy.py` and pytest)

### Setup
```bash
npm ci
cp .env.example .env   # add your API_KEY for the proxy / CLI
```

### Run Frontend & Proxy
```bash
# Terminal 1: FastAPI proxy (reads config.json + server/system_prompt.txt)
cd server
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python chat_proxy.py

# Terminal 2: Vite dev server (proxies /api/chat -> 127.0.0.1:8020/v1/chat)
npm run dev
```

### Verification & Tests
```bash
npm run lint                   # ESLint + TypeScript + react-hooks + jsx-a11y
npm run check:derived          # Verify llms.txt, system_prompt.txt, legal pages, robots & sitemap
npm run check:network          # Validate agentic/tdeak67_portfolio.hocon & network JSON
npm test                       # Run Vitest unit & data-invariant tests
pytest -v tests/test_chat_proxy.py   # Run FastAPI proxy tests (mocked upstream)
npm run build                  # Run prebuild checks + tsc + vite build
npm run test:e2e               # Run Playwright + axe-core WCAG & runtime tests
```

---

## Site Management CLI (`npm run manage`)

All commands operate on `public/projects.json` and `public/profile-data.json`, validate all derived artifacts in memory before writing atomically, and regenerate derived files:

```bash
npm run manage project list
npm run manage project add --title "App Name" --desc "Description" --live "https://app.live" --github "https://github.com/..." --badge "AI Tool" --highlight
npm run manage project toggle <project-id>
npm run manage project remove <project-id>
npm run manage cv path/to/cv.txt --dry-run
npm run manage cv path/to/cv.txt
```

---

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the multi-stage Docker build (`nginx:1.28-alpine`), `deploy/nginx-tdeak67.com.conf` host reverse-proxy setup, non-root `deploy/tdeak67-chat-proxy.service` systemd unit, and post-deploy `curl -I` checks.

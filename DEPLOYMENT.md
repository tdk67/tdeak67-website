# tdeak67.com — Deployment Reference

## Infrastructure Overview
- **Host nginx vhost:** `/etc/nginx/sites-available/tdeak67.com` (reference config in [deploy/nginx-tdeak67.com.conf](deploy/nginx-tdeak67.com.conf))
- **SSL certs:** `/etc/letsencrypt/live/tdeak67.com/` (managed by Certbot auto-renew)
- **Docker image:** `tdeak67:latest` (multi-stage `node:22-alpine` → `nginx:1.28-alpine` in [Dockerfile](Dockerfile))
- **Docker container:** `tdeak67-website` (restart: unless-stopped, port: `127.0.0.1:8005→80`)
- **Chat proxy service:** [deploy/tdeak67-chat-proxy.service](deploy/tdeak67-chat-proxy.service) running as dedicated non-root user `tdeak-proxy` on `127.0.0.1:8020`

## Host Nginx Setup
Copy [deploy/nginx-tdeak67.com.conf](deploy/nginx-tdeak67.com.conf) to `/etc/nginx/sites-available/tdeak67.com` so security headers are managed solely by the container (preventing duplicate headers or `X-Frame-Options: SAMEORIGIN` blocking `/bridge/action-bridge.html`):
```bash
sudo cp deploy/nginx-tdeak67.com.conf /etc/nginx/sites-available/tdeak67.com
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

## Rebuild & Redeploy Static Site (Multi-Stage Docker)
```bash
cd /opt/tdeak67_website \
  && docker build -t tdeak67:latest . \
  && docker rm -f tdeak67-website || true \
  && docker run -d --name tdeak67-website --restart unless-stopped -p 127.0.0.1:8005:80 tdeak67:latest
```

## Deploy Chat Proxy (Non-Root Systemd Service)
```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin tdeak-proxy || true
# Replace REPLACE_WITH_ABSOLUTE_PATH with your repo path (e.g. /opt/tdeak67_website)
sudo sed "s|REPLACE_WITH_ABSOLUTE_PATH|/opt/tdeak67_website|g" deploy/tdeak67-chat-proxy.service \
  | sudo tee /etc/systemd/system/tdeak67-chat-proxy.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now tdeak67-chat-proxy
```

## Post-Deploy Verification
```bash
curl -s -I https://tdeak67.com/
curl -s -I https://tdeak67.com/agent-manifest.json
curl -s -I https://tdeak67.com/bridge/action-bridge.html
curl -s -I https://tdeak67.com/runtime/sandbox-worker.js
curl -s http://127.0.0.1:8020/health
docker ps --filter name=tdeak67-website
```
Expected headers:
- `https://tdeak67.com/agent-manifest.json`: `200`, `Access-Control-Allow-Origin: *`, single `Strict-Transport-Security`
- `https://tdeak67.com/bridge/action-bridge.html`: `200`, `Access-Control-Allow-Origin: *`, **no** `X-Frame-Options`, `frame-ancestors *` in CSP
- `https://tdeak67.com/runtime/sandbox-worker.js`: `200`, `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none';`

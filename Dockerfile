# Stage 1: Build static bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Serve via hardened nginx (pin by SHA256 digest during release builds if desired)
FROM nginx:1.28-alpine

COPY --from=builder /app/dist/ /usr/share/nginx/html/
COPY deploy/nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx-docker.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:80/ || exit 1

# syntax=docker/dockerfile:1.7
# ResolveGraph web: Vite build served by nginx with /api proxied to FastAPI.
# Build context: ./frontend (docker compose service "web").

FROM node:24-alpine AS build
WORKDIR /app
ENV CI=true
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
# VITE_STATIC_DEMO=true bakes in the in-browser engine for backend free previews.
ARG VITE_STATIC_DEMO=false
ENV VITE_STATIC_DEMO=${VITE_STATIC_DEMO}
RUN npm run build

FROM nginx:1.29-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO /dev/null http://127.0.0.1/healthz || exit 1

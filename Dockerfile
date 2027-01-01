# syntax=docker/dockerfile:1
# Two images: `api` runs the simulator, `web` serves the built interface. See compose.yaml.

FROM python:3.12-slim AS api
WORKDIR /app
COPY pyproject.toml README.md LICENSE NOTICE ./
COPY src ./src
RUN pip install --no-cache-dir . && useradd --create-home pilot
USER pilot
EXPOSE 8000
# All interfaces of the container; compose.yaml decides who reaches it from outside.
CMD ["uavsim", "serve", "--host", "0.0.0.0"]

FROM node:22-slim AS web-build
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine AS web
COPY --from=web-build /web/dist /usr/share/nginx/html
# `npm run dev` can start the simulator for the page. Here it is a container of its own and always on.
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 8080;
    root /usr/share/nginx/html;
    location /api/backend/ {
        default_type application/json;
        return 200 '{"state":"running","message":"Runs in its own container"}';
    }
}
EOF
EXPOSE 8080

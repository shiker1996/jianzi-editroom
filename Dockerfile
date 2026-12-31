FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production WORKBENCH_CONFIG_ROOT=/workspace WORKBENCH_WORKSPACE_ROOT=/workspace WORKBENCH_GATEWAY_HOST=0.0.0.0 WORKBENCH_GATEWAY_PORT=8080
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates chromium git && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
COPY package.json package-lock.json ./
COPY skills ./skills
COPY scripts ./scripts
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.mjs ./
COPY server ./server
COPY public ./public
COPY plugins ./plugins
COPY prompts ./prompts
COPY agent-integrations ./agent-integrations
RUN mkdir -p /workspace && chown -R node:node /workspace /app
USER node
EXPOSE 8080
VOLUME /workspace
CMD ["node","scripts/runtime/server-gateway.mjs"]

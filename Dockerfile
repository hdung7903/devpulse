# Image dùng chung cho cả web và worker (khác nhau ở command).
FROM mcr.microsoft.com/playwright:v1.66.1-noble AS base
ENV DEBIAN_FRONTEND=noninteractive TZ=Asia/Ho_Chi_Minh
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg python3 python3-venv fonts-noto-core fonts-noto-color-emoji ca-certificates curl tzdata \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/tts && /opt/tts/bin/pip install --no-cache-dir edge-tts==7.4.2 piper-tts==1.9.2
ENV PYTHON_BIN=/opt/tts/bin/python
WORKDIR /app

FROM base AS build
# better-sqlite3 cần biên dịch native cho Node của image
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN pnpm run build && pnpm prune --prod

FROM base
COPY scripts ./scripts
RUN bash scripts/fetch-piper.sh
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY config ./config
COPY assets ./assets
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 \
    PIPER_MODEL=/app/assets/piper/vi_VN-vais1000-medium.onnx
# Chạy bằng user thường (có sẵn trong image Playwright, uid 1001). Volume mới sẽ kế thừa quyền của /data.
RUN mkdir -p /data && chown -R pwuser:pwuser /data
USER pwuser
ENV HOME=/home/pwuser
VOLUME /data
EXPOSE 3000
CMD ["node", "dist/web.js"]

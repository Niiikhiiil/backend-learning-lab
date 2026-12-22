FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
RUN mkdir -p /data/uploads && chown -R node:node /data /app
USER node
ENV PORT=3000 DATABASE=/data/learning.sqlite UPLOAD_DIR=/data/uploads
EXPOSE 3000
CMD ["node","src/server.ts"]

FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY server.js game.js ai.js ./
COPY public public
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/data/match.db
USER node
VOLUME /data
EXPOSE 3000
CMD ["node","server.js"]

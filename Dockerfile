FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG API_ORIGIN=http://127.0.0.1:4000
ENV NEXT_TELEMETRY_DISABLED=1
RUN API_ORIGIN=$API_ORIGIN npm run build && rm -rf web/.next/cache
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["npm","start"]

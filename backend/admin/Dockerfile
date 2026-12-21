FROM node:20-bookworm-slim AS ui-builder
WORKDIR /ui
COPY ui/package.json ./
RUN npm install
COPY ui/ ./
ARG VITE_TABLE_COUNT="20"
ENV VITE_TABLE_COUNT=$VITE_TABLE_COUNT
RUN npm run build

FROM node:20-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY src ./src
COPY --from=ui-builder /ui/dist ./public
EXPOSE 3003
CMD ["node", "src/index.js"]

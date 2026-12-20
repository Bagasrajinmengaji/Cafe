FROM node:20-bookworm-slim AS builder
WORKDIR /build
COPY frontend/package.json ./
RUN npm install
COPY frontend/ ./

ARG VITE_MIDTRANS_CLIENT_KEY=""
ARG VITE_MIDTRANS_IS_PRODUCTION="false"
ARG VITE_TABLE_COUNT="20"
ENV VITE_MIDTRANS_CLIENT_KEY=$VITE_MIDTRANS_CLIENT_KEY
ENV VITE_MIDTRANS_IS_PRODUCTION=$VITE_MIDTRANS_IS_PRODUCTION
ENV VITE_TABLE_COUNT=$VITE_TABLE_COUNT

RUN npm run build

FROM nginx:1.27-alpine
RUN rm -f /etc/nginx/conf.d/default.conf
COPY gateway/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /build/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

# Multi-stage standalone frontend Dockerfile (works on Cloud Run, Render, Fly.io, and Docker Compose)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_DEFAULT_BACKEND_URL=
ARG VITE_SAME_ORIGIN_BACKEND=false
ENV VITE_DEFAULT_BACKEND_URL=${VITE_DEFAULT_BACKEND_URL} \
    VITE_SAME_ORIGIN_BACKEND=${VITE_SAME_ORIGIN_BACKEND}
RUN npm run build

FROM nginx:1.27-alpine AS runtime
ENV PORT=80
COPY nginx.standalone.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

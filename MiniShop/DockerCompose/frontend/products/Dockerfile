# Build flow for an Angular app: "ng build" compiles the TypeScript and bundles everything into
# plain HTML, JavaScript and CSS files. A small nginx image then serves those files.
# Two stages: Node.js and node_modules exist only in the first one.

# Stage 1 "build": install the packages, then build the app.
FROM node:26-alpine AS build
ENV NG_CLI_ANALYTICS=false
WORKDIR /src
# Packages first. Docker caches this step until package.json or package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Production build (the default configuration). Result: dist/products/browser/
# angular.json sets baseHref to /products/: the gateway forwards every /products/... request here.
RUN npx ng build

# Stage 2 "runtime": nginx serving the built files from /usr/share/nginx/html/products/.
FROM nginx:1.30-alpine
# Remove nginx's own welcome page, so the image holds only this app.
RUN rm -rf /usr/share/nginx/html/*
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/products/browser /usr/share/nginx/html/products
EXPOSE 80

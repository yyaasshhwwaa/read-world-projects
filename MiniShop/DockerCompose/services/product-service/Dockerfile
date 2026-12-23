# Build flow for Node.js: plain JavaScript has no compile step.
# Install the packages with npm, copy the code, run it.
FROM node:26-alpine

ENV NODE_ENV=production
WORKDIR /app

# 1. Packages first. Docker caches this step until package.json or package-lock.json changes.
#    "npm ci" installs exactly the versions written in package-lock.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# 2. Then the code.
COPY src ./src

# 3. The official Node image has a normal user called "node". Run as that user instead of root.
USER node

EXPOSE 3000
CMD ["node", "src/server.js"]

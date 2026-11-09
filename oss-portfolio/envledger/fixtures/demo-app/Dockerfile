FROM node:20-alpine
ARG NODE_VERSION=20
ENV NODE_ENV=production
WORKDIR /app
COPY . .
RUN npm ci --omit=dev
CMD ["node", "dist/server.js"]

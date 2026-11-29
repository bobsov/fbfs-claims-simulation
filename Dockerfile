FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
COPY sample-documents ./sample-documents
RUN npm run build && npm prune --omit=dev && mkdir -p /app/data && chown -R node:node /app/data
USER node
ENV PORT=8099 NODE_ENV=production
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://localhost:8099/health || exit 0
CMD ["node", "dist/server.js"]

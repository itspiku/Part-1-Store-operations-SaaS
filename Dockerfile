# One image for everything: the web app, its migrations and the demo reset.
#   node server.js                     the app
#   node ops/bin/deploy-database.mjs   prepares the database
#   node ops/bin/reset-demo.mjs        rebuilds the demo stores

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV BUILD_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1
# There may be no public files, but the next stage copies the folder.
RUN mkdir -p public && npm run build && npm run build:ops

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000

# Amazon signs its database certificates itself, so Node has to be told to trust them.
ADD --chmod=444 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/rds.pem

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/ops ./ops
COPY --chown=node:node db ./db

USER node
EXPOSE 3000
CMD ["node", "server.js"]

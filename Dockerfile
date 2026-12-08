FROM node:24-bookworm AS professional
WORKDIR /src
COPY . .
RUN sed -i "s/const runtimeOverride = .*;/const runtimeOverride = '\/api';/" core/environment.js \
 && npm install --no-save --no-package-lock esbuild@0.25.12 \
 && node scripts/build-web.mjs
RUN printf '%s\n' '3bce027076187834e29998e5bfc75859a734319e' > dist/__preview_revision \
 && node --input-type=module -e 'await import("./backend/server.mjs")'

FROM node:24-bookworm AS core
ARG CORE_REVISION=a14232d889f573948033325086ef0f84bfc0448e
WORKDIR /src
RUN git init -q && git fetch --no-tags --depth=1 https://github.com/co-va/core.git "$CORE_REVISION" \
 && git checkout --detach -q FETCH_HEAD && test "$(git rev-parse HEAD)" = "$CORE_REVISION"
RUN node scripts/build-pages.mjs \
 && sed -i 's|https://prof\.va-tools\.ru/api/professional/|http://127.0.0.1:3100/|g' \
    server/src/finance/professional-payment-plan.ts \
    server/src/inventory/professional-purchase-order-plan.ts \
    server/src/inventory/professional-record-stock-plan.ts
WORKDIR /src/server
RUN npm install --legacy-peer-deps && npx prisma generate && npm run build

FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends nginx fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default
COPY --from=core /usr/local/bin/node /usr/local/bin/node
COPY --from=core /src/server/ /srv/core/server/
COPY --from=core /src/core/ /srv/core/core/
COPY --from=core /src/_site/ /srv/core/site/
COPY --from=professional /src/dist/ /srv/professional/
COPY --from=professional /src/backend/ /srv/professional-server/backend/
COPY --from=professional /src/core/ /srv/professional-server/core/
COPY --from=professional /src/node_modules/ /srv/professional-server/node_modules/
COPY --from=professional /src/package.json /srv/professional-server/package.json
COPY staging/runtime/nginx.conf /etc/nginx/conf.d/staging.conf
COPY staging/runtime/start.sh /usr/local/bin/start-isolated-staging
COPY staging/runtime/fixture.cjs /srv/core/server/scripts/receipt-staging-fixture.cjs
RUN chmod 0755 /usr/local/bin/start-isolated-staging && nginx -t
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/start-isolated-staging"]

FROM node:22-alpine AS build
WORKDIR /src
COPY . .
RUN npm install --no-save --no-package-lock esbuild@0.25.12
RUN node scripts/build-web.mjs

FROM nginx:1.27-alpine
# Keep the public trust store current; never disable upstream TLS validation.
RUN apk add --no-cache --upgrade ca-certificates git nodejs font-dejavu && update-ca-certificates
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-api.conf /etc/nginx/professional-api.conf
COPY --from=build /src/node_modules /opt/professional-preview-builder/node_modules
COPY --from=build /src/backend/ /opt/professional-preview-builder/backend/
COPY --from=build /src/package.json /opt/professional-preview-builder/package.json
COPY --from=build /src/core/finance/rules.js /opt/professional-preview-builder/core/finance/rules.js
COPY --from=build /src/core/finance/dds/special-finance-actions.js /opt/professional-preview-builder/core/finance/dds/special-finance-actions.js
COPY --from=build /src/core/loyalty/price-condition.js /opt/professional-preview-builder/core/loyalty/price-condition.js
COPY --from=build /src/core/time/zone.js /src/core/time/math.js /opt/professional-preview-builder/core/time/
COPY --from=build /src/core/inventory/stock-movement-quantity.js /src/core/inventory/supplier-offer-pricing.js /src/core/inventory/consumption-group-totals.js /src/core/inventory/warehouse-pricing.js /opt/professional-preview-builder/core/inventory/
COPY --from=build /src/core/loyalty/deposit/funding-progress.js /src/core/loyalty/deposit/term-window.js /opt/professional-preview-builder/core/loyalty/deposit/
# Fail the build itself if the packaged Node server cannot resolve an import.
RUN node --input-type=module -e 'await import("file:///opt/professional-preview-builder/backend/server.mjs")'
COPY scripts/build-web.mjs /opt/professional-preview-builder/build-web.mjs
COPY scripts/refresh-preview.sh /usr/local/bin/professional-preview-refresh
COPY scripts/start-preview.sh /docker-entrypoint.d/40-professional-preview.sh
RUN chmod 755 /usr/local/bin/professional-preview-refresh /docker-entrypoint.d/40-professional-preview.sh
COPY --from=build /src/dist/ /usr/share/nginx/html/
EXPOSE 3000

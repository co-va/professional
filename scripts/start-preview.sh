#!/bin/sh
# The main server must start even if GitHub is temporarily unavailable.
/usr/local/bin/professional-preview-refresh &

# An export backend failure must not stop the existing web/API gateway.
(while :; do
  node /opt/professional-preview-builder/backend/server.mjs || true
  sleep 2
done) &

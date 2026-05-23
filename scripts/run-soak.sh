#!/bin/bash
# Run the soak test separately — it's slow.
# Pass SOAK_DURATION=30m for a real endurance run.
DURATION=${SOAK_DURATION:-5m}
echo "Running soak test for ${DURATION}..."
cd tests
npm run bundle
k6 run -e SOAK_DURATION=$DURATION dist/soak/soak-test.js 2>&1 | node reporter.js

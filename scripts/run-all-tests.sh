#!/bin/bash
# Runs all tests in order: smoke → load → stress → spike
# Stops on first failure.
set -e

echo ""
echo "======================================"
echo "  PERFORMANCE TESTING SUITE"
echo "======================================"

cd tests
npm run bundle

echo ""
echo ">> [1/4] SMOKE TEST"
k6 run dist/smoke/smoke-test.js 2>&1 | node reporter.js

echo ""
echo ">> [2/4] LOAD TEST"
k6 run dist/load/load-test.js 2>&1 | node reporter.js

echo ""
echo ">> [3/4] STRESS TEST"
k6 run dist/stress/stress-test.js 2>&1 | node reporter.js

echo ""
echo ">> [4/4] SPIKE TEST"
k6 run dist/spike/spike-test.js 2>&1 | node reporter.js

echo ""
echo "All tests complete."

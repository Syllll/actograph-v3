#!/usr/bin/env bash
# Build only. No tag, release or upload. ACTOGRAPH_TEST_UPDATES=1 enables the private updater.
set -euo pipefail
cd "$(dirname "$0")/.."
export ACTOGRAPH_DESKTOP_CHANNEL=test
export ACTOGRAPH_BUILD_SHA="${ACTOGRAPH_BUILD_SHA:-$(git rev-parse HEAD)}"
bash scripts/build-electron.sh
node scripts/desktop-test.mjs verify

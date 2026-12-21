#!/usr/bin/env bash
# The public repository only receives ciphertext. No decryption key on runners.
set -euo pipefail
[[ "$ACTOGRAPH_DESKTOP_CHANNEL" = test && "$GITHUB_REF" = "refs/tags/$GITHUB_REF_NAME" ]]
node scripts/desktop-test.mjs verify
bash scripts/desktop-test/encrypt.sh

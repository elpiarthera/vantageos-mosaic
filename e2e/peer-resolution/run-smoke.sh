#!/usr/bin/env bash
# Gate 2 — driver: install + run both peer-resolution fixtures.
#
# FAITHFUL-INSTALL CONTRACT (v0.3.0 — peerDeps optionality fix):
# Earlier versions installed the fixtures with `npm install file:../../../packages/mosaic`,
# which npm resolves as a SYMLINK into the monorepo source tree. Node then resolves
# the bundle's `preact/*` / `react/*` imports by climbing out of the fixture and into
# the monorepo root node_modules — where BOTH preact and react are hoisted (devDeps).
# That made `@vantageos/mosaic/preact/progress` resolve from a react-only fixture even
# though preact was not a fixture dependency: a FALSE PASS that hid the real packaging
# contract.
#
# A real npm consumer installs `@vantageos/mosaic` as an ISOLATED, non-symlinked package
# under its own node_modules with NO monorepo parent to climb into. We reproduce that
# faithfully here: `pnpm pack` both packages (which rewrites the `workspace:*` tokens
# dep to a concrete version), then install the tarballs into a throwaway consumer dir
# created OUTSIDE the repo tree (mktemp -d), alongside ONLY the peer the fixture declares.
# The fixture assertions (index.mjs) are untouched.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MOSAIC_PKG="$ROOT/packages/mosaic"
TOKENS_PKG="$ROOT/packages/mosaic-tokens"

# --- Pack both packages (pnpm rewrites workspace: protocol to real versions) ---
echo "=== Gate 2: packing @vantageos/mosaic + @vantageos/mosaic-tokens ==="
TARBALL_DIR="$(mktemp -d)"
TOKENS_TGZ="$TARBALL_DIR/$(cd "$TOKENS_PKG" && pnpm pack --pack-destination "$TARBALL_DIR" | tail -1 | xargs basename)"
MOSAIC_TGZ="$TARBALL_DIR/$(cd "$MOSAIC_PKG" && pnpm pack --pack-destination "$TARBALL_DIR" | tail -1 | xargs basename)"
echo "tokens tarball: $TOKENS_TGZ"
echo "mosaic tarball: $MOSAIC_TGZ"

# Peers each fixture is allowed to install (and ONLY those).
declare -A FIXTURE_PEERS=(
  ["react-only"]="react@^19.1.0 react-dom@^19.1.0"
  ["preact-only"]="preact@^10.25.0"
  ["react-rxjs"]="react@^19.1.0 react-dom@^19.1.0 rxjs@^7.8.0"
)

# Type packages each fixture needs to compile the declarations, installed after the load checks.
# The compiler is the repo's own version.
TYPESCRIPT="typescript@$(node -p "require('$ROOT/node_modules/typescript/package.json').version")"
declare -A FIXTURE_TYPES=(
  ["react-only"]="@types/react@^19.1.0 @types/react-dom@^19.1.0"
  ["preact-only"]=""
  ["react-rxjs"]="@types/react@^19.1.0 @types/react-dom@^19.1.0"
)

CONSUMERS=()
# Contract keys load-asserted by the peer-free consumers (react-only, preact-only), checked against
# the whole contract after the last run.
PEER_FREE_ASSERTED="$TARBALL_DIR/peer-free-asserted.txt"
: > "$PEER_FREE_ASSERTED"
cleanup() {
  rm -rf "$TARBALL_DIR" "${CONSUMERS[@]}" 2>/dev/null || true
}
trap cleanup EXIT

for fixture in react-only preact-only react-rxjs; do
  echo "=== Gate 2 fixture: $fixture ==="
  CONSUMER="$(mktemp -d)"
  CONSUMERS+=("$CONSUMER")

  # Isolated consumer manifest — no monorepo parent, no extra deps.
  cat > "$CONSUMER/package.json" <<EOF
{ "name": "mosaic-peer-resolution-$fixture-consumer", "version": "0.0.0", "private": true, "type": "module" }
EOF
  cp "$ROOT/e2e/peer-resolution/$fixture/index.mjs" "$CONSUMER/index.mjs"

  # Install the packed tarballs + ONLY the peer this fixture declares.
  # --no-save / --no-package-lock keep the install ephemeral and deterministic.
  # --legacy-peer-deps is REQUIRED for a faithful optionality test: npm 7+ auto-
  # installs the *transitive* peer deps of mosaic's own dependencies (e.g.
  # @tanstack/react-virtual peers react/react-dom). Without this flag a preact-only
  # consumer would silently acquire react in node_modules, letting react/* subpaths
  # resolve and producing a FALSE FAIL. A consumer that has deliberately chosen one
  # runtime does not want the other auto-pulled — this flag models that choice. The
  # fixture assertions themselves are untouched.
  ( cd "$CONSUMER" && npm install --no-package-lock --no-save --no-audit --no-fund \
      --legacy-peer-deps --silent \
      "$MOSAIC_TGZ" "$TOKENS_TGZ" ${FIXTURE_PEERS[$fixture]} )

  ( cd "$CONSUMER" && node index.mjs )

  # Every-exports-key probe, phase 1: the react-only consumer holds exactly the README's React
  # install line (react + react-dom). Every JS key of the PACKED exports map must load with at
  # least one export, or be refused for an absent optional peer its built entry imports.
  # Each run also holds the peer-free contract (package.json `vantageos.peerFree`): a contract key
  # whose contract peers are all installed here must load, and its derived peers must stay inside
  # its contract; the keys it load-asserted are appended to $PEER_FREE_ASSERTED.
  if [ "$fixture" = "react-only" ]; then
    echo "=== Gate 2 exports probe: README React consumer (react + react-dom) ==="
    cp "$ROOT/e2e/peer-resolution/exports-probe.mjs" "$CONSUMER/exports-probe.mjs"
    PROBE_MISSING="$TARBALL_DIR/probe-missing-peers.txt"
    ( cd "$CONSUMER" && node exports-probe.mjs --missing-out "$PROBE_MISSING" \
        --peer-free-out "$PEER_FREE_ASSERTED" )
  fi
  # The README Preact consumer (preact only): same probe, so `./preact` is load-asserted where
  # its README line says it needs nothing else.
  if [ "$fixture" = "preact-only" ]; then
    echo "=== Gate 2 exports probe: README Preact consumer (preact) ==="
    cp "$ROOT/e2e/peer-resolution/exports-probe.mjs" "$CONSUMER/exports-probe.mjs"
    ( cd "$CONSUMER" && node exports-probe.mjs --peer-free-out "$PEER_FREE_ASSERTED" )
  fi

  # Types probe: the packed declarations of the contract keys compile with skipLibCheck off.
  echo "=== Gate 2 types probe: $fixture ==="
  cp "$ROOT/e2e/peer-resolution/types-probe.mjs" "$CONSUMER/types-probe.mjs"
  ( cd "$CONSUMER" && npm install --no-package-lock --no-save --no-audit --no-fund \
      --legacy-peer-deps --silent \
      "$MOSAIC_TGZ" "$TOKENS_TGZ" ${FIXTURE_PEERS[$fixture]} "$TYPESCRIPT" ${FIXTURE_TYPES[$fixture]} )
  USAGE=()
  if [ -f "$ROOT/e2e/peer-resolution/$fixture/usage.tsx" ]; then
    cp "$ROOT/e2e/peer-resolution/$fixture/usage.tsx" "$CONSUMER/usage.tsx"
    USAGE=(usage.tsx)
  fi
  ( cd "$CONSUMER" && node types-probe.mjs "${USAGE[@]}" )
done

# Every-exports-key probe, phase 2: a fresh consumer with the README React peers PLUS every
# optional peer phase 1 found a key refusing without (written by the probe, at the range
# package.json declares). Every JS key must now load with at least one export.
echo "=== Gate 2 exports probe: with the optional peers the refused keys need ==="
mapfile -t PROBE_PEERS < "$PROBE_MISSING"
echo "optional peers added: ${PROBE_PEERS[*]:-(none: phase 1 refused no key)}"
CONSUMER="$(mktemp -d)"
CONSUMERS+=("$CONSUMER")
printf '%s\n' '{ "name": "mosaic-exports-probe-with-peers-consumer", "version": "0.0.0", "private": true, "type": "module" }' \
  > "$CONSUMER/package.json"
cp "$ROOT/e2e/peer-resolution/exports-probe.mjs" "$CONSUMER/exports-probe.mjs"
( cd "$CONSUMER" && npm install --no-package-lock --no-save --no-audit --no-fund \
    --legacy-peer-deps --silent \
    "$MOSAIC_TGZ" "$TOKENS_TGZ" ${FIXTURE_PEERS[react-only]} "${PROBE_PEERS[@]}" )
( cd "$CONSUMER" && node exports-probe.mjs --expect-all-load )

# Peer-free contract coverage: every `vantageos.peerFree` key was load-asserted in a consumer that
# held only its contract peers. A contract key no consumer covers fails, by name.
echo "=== Gate 2 peer-free contract coverage ==="
( cd "$CONSUMER" && node exports-probe.mjs --peer-free-coverage "$PEER_FREE_ASSERTED" )

echo "PASS: Gate 2 peerDeps optionality smoke — all fixtures, the exports probe and the peer-free contract green"

#!/usr/bin/env bash
# probe-gate-local.sh — proves scripts/gate-local.mjs BITES, in both directions.
#
# Self-contained: the repo root is derived from this file's own location; every
# fixture is written into a private mktemp dir; the runner is always called with
# `--base HEAD` so no remote ref is needed. Nothing is read from the caller's env.
#
# Domain of "what the runner refuses" (census, derived from the runner's own tables
# WORKFLOW_KEYS / JOB_KEYS / STEP_KEYS plus its shell / matrix / `if:` handling):
#   unknown workflow key · unknown job key · unknown step key · multi-value matrix
#   · non-bash shell · `if:` it cannot interpret
# One MUST_BLOCK mutation per form. Every mutation's landing is grep-asserted BEFORE
# the runner's verdict is read. A setup failure is a loud FAIL, never a pass.
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNNER="$ROOT/scripts/gate-local.mjs"
REAL_CI="$ROOT/.github/workflows/ci.yml"
TMP="$(mktemp -d)"
case "$TMP" in /*/?*) ;; *) echo "PROBE SETUP FAILURE: bad mktemp dir '$TMP'" >&2; exit 1 ;; esac
MUTS=()
cleanup() { rm -rf -- "$TMP"; [ "${#MUTS[@]}" -gt 0 ] && rm -f -- "${MUTS[@]}"; return 0; }
trap cleanup EXIT

FAILS=0
PASSES=0
pass() { PASSES=$((PASSES + 1)); echo "PASS  $1"; }
fail() { FAILS=$((FAILS + 1)); echo "FAIL  $1" >&2; }

# run_gate <outfile> <args...> : runs the runner, stdout+stderr -> outfile, sets RC.
RC=0
run_gate() {
  local out="$1"; shift
  node "$RUNNER" "$@" >"$out" 2>&1
  RC=$?
}

# landed <file> <fixed-string> <label> : the mutation must be present in the fixture.
landed() {
  if grep -qF -- "$2" "$1"; then return 0; fi
  fail "SETUP: mutation '$3' did not land in $1 (looked for: $2)"
  return 1
}

echo "== preconditions =="
[ -f "$REAL_CI" ] && pass "real ci.yml present" || fail "SETUP: $REAL_CI missing"
[ -f "$RUNNER" ] && pass "runner present" || fail "SETUP: $RUNNER missing — nothing to probe"
if grep -qF '"gate:local": "node scripts/gate-local.mjs"' "$ROOT/package.json"; then
  pass "package.json wires gate:local"
else
  fail "package.json does not wire \"gate:local\": \"node scripts/gate-local.mjs\""
fi

HEAD_ARGS=(--base HEAD)

echo "== MUST_BLOCK (a): a failing run step => exit 1, step named =="
cat >"$TMP/fail.yml" <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - name: fail-step-marker
        run: exit 3
YML
if landed "$TMP/fail.yml" "exit 3" "failing step"; then
  run_gate "$TMP/fail.out" --workflow "$TMP/fail.yml" "${HEAD_ARGS[@]}"
  [ "$RC" -eq 1 ] && pass "(a) exit code is 1" || fail "(a) expected exit 1, got $RC: $(head -c 400 "$TMP/fail.out")"
  grep -qF "FAILED:  j#1 fail-step-marker (exit 3)" "$TMP/fail.out" \
    && pass "(a) failing step named in the summary" \
    || fail "(a) summary does not name the failing step: $(head -c 400 "$TMP/fail.out")"
  grep -qF "gate:local — 1 run / 1 total, 0 skipped, 1 failed" "$TMP/fail.out" \
    && pass "(a) summary line exact" || fail "(a) summary line missing/wrong"
fi

echo "== MUST_BLOCK (b): constructs the runner cannot interpret => exit 2, named =="
# block_case <label> <needle-in-fixture> <name-the-runner-must-print> <yaml via stdin>
block_case() {
  local label="$1" needle="$2" named="$3" f="$TMP/b-$1.yml"
  cat >"$f"
  landed "$f" "$needle" "$label" || return 0
  run_gate "$TMP/b-$label.out" --workflow "$f" "${HEAD_ARGS[@]}"
  [ "$RC" -eq 2 ] && pass "(b/$label) exit code is 2" || fail "(b/$label) expected exit 2, got $RC: $(head -c 400 "$TMP/b-$label.out")"
  grep -qF -- "$named" "$TMP/b-$label.out" \
    && pass "(b/$label) names '$named'" \
    || fail "(b/$label) output does not name '$named': $(head -c 400 "$TMP/b-$label.out")"
}

block_case matrix-multi 'node: ["20.x", "22.x"]' 'matrix' <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: ["20.x", "22.x"]
    steps:
      - run: echo hi
YML
block_case workflow-key 'services:' 'services' <<'YML'
name: fixture
on: [push]
services:
  x: y
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
YML
block_case job-key 'container:' 'container' <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    container: node:22
    steps:
      - run: echo hi
YML
block_case step-key 'continue-on-error:' 'continue-on-error' <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
        continue-on-error: true
YML
block_case shell 'shell: pwsh' 'pwsh' <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
        shell: pwsh
YML
block_case if-expr "if: contains(github.ref, 'x')" 'contains' <<'YML'
name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
        if: contains(github.ref, 'x')
YML

echo "== MUST_PASS: --list on the real ci.yml; plan names every run: step =="
run_gate "$TMP/real.out" --list --workflow "$REAL_CI" "${HEAD_ARGS[@]}"
[ "$RC" -eq 0 ] && pass "--list on real ci.yml exits 0" || fail "--list on real ci.yml exited $RC: $(head -c 400 "$TMP/real.out")"

# Derived, never typed: the number of run: steps and uses: steps in ci.yml.
RUN_STEPS="$(grep -cE '^[[:space:]]*(-[[:space:]]+)?run:' "$REAL_CI")"
USES_STEPS="$(grep -cE '^[[:space:]]*(-[[:space:]]+)?uses:' "$REAL_CI")"
PLAN_LINES="$(grep -cE '^--- (WOULD RUN|SKIP) ' "$TMP/real.out")"
[ "$RUN_STEPS" -gt 0 ] && pass "derived run: step count from ci.yml = $RUN_STEPS (positive control: > 0)" \
  || fail "SETUP: derived 0 run: steps from ci.yml — the grep pattern is dead"
if [ "$PLAN_LINES" -eq $((RUN_STEPS + USES_STEPS)) ]; then
  pass "plan lists every step: $PLAN_LINES lines = $RUN_STEPS run: + $USES_STEPS uses:"
else
  fail "plan lists $PLAN_LINES steps, ci.yml has $RUN_STEPS run: + $USES_STEPS uses:"
fi
grep -qE '^gate:local — [0-9]+ run / [0-9]+ total, [0-9]+ skipped, 0 failed' "$TMP/real.out" \
  && pass "--list prints the summary line" || fail "--list summary line missing"

echo "== DERIVED, not typed: a step appended to a copy of ci.yml appears with no runner edit =="
awk '{ print } /tarball-cited-paths-guard\.mjs/ { print "      - name: zz-added"; print "        run: echo zz-added" }' \
  "$REAL_CI" >"$TMP/added.yml"
if landed "$TMP/added.yml" "run: echo zz-added" "appended step"; then
  run_gate "$TMP/added.out" --list --workflow "$TMP/added.yml" "${HEAD_ARGS[@]}"
  [ "$RC" -eq 0 ] && pass "--list on the mutated copy exits 0" || fail "--list on mutated copy exited $RC"
  grep -qE '^--- WOULD RUN .*zz-added' "$TMP/added.out" \
    && pass "zz-added is in the plan as a runnable step" \
    || fail "zz-added missing from the plan"
  ADDED_LINES="$(grep -cE '^--- (WOULD RUN|SKIP) ' "$TMP/added.out")"
  [ "$ADDED_LINES" -eq $((PLAN_LINES + 1)) ] && pass "plan grew by exactly one step" \
    || fail "plan went $PLAN_LINES -> $ADDED_LINES, expected +1"
fi

echo "== MUST_SKIP: a publishing job never runs, whatever form the publish command takes =="
# Forms of "publish" after a package manager: bare, with flags between, each manager.
# The job also holds `exit 3`: if the job were NOT skipped the run would fail (exit 1).
i=0
for cmd in "npm publish" "pnpm publish" "pnpm --filter @scope/pkg publish --access public" \
           "yarn publish" "bun publish"; do
  i=$((i + 1)); f="$TMP/pub-$i.yml"
  cat >"$f" <<YML
name: fixture
on: [push]
jobs:
  pub:
    runs-on: ubuntu-latest
    steps:
      - run: exit 3
      - run: $cmd
YML
  landed "$f" "run: $cmd" "publish form $i" || continue
  run_gate "$TMP/pub-$i.out" --workflow "$f" "${HEAD_ARGS[@]}"
  if [ "$RC" -eq 0 ] && grep -qF "gate:local — 0 run / 2 total, 2 skipped, 0 failed" "$TMP/pub-$i.out" \
     && grep -qF "publishes to the remote" "$TMP/pub-$i.out"; then
    pass "publish form '$cmd' => job skipped with a reason"
  else
    fail "publish form '$cmd' not skipped (exit $RC): $(head -c 400 "$TMP/pub-$i.out")"
  fi
done

echo "== browser steps: skipped with a reason by default, run with --install-browsers =="
cat >"$TMP/browser.yml" <<'YML'
name: fixture
on: [push]
jobs:
  b:
    runs-on: ubuntu-latest
    steps:
      - name: install-browser
        run: pnpm exec playwright install --with-deps chromium
      - name: drive-browser
        run: pnpm exec playwright test
YML
if landed "$TMP/browser.yml" "playwright test" "browser steps"; then
  run_gate "$TMP/browser-default.out" --list --workflow "$TMP/browser.yml" "${HEAD_ARGS[@]}"
  grep -qF "gate:local — 0 run / 2 total, 2 skipped, 0 failed" "$TMP/browser-default.out" \
    && pass "browser install + driver skipped by default" \
    || fail "browser steps not skipped by default: $(head -c 400 "$TMP/browser-default.out")"
  run_gate "$TMP/browser-on.out" --list --workflow "$TMP/browser.yml" "${HEAD_ARGS[@]}" --install-browsers
  grep -qF "gate:local — 2 run / 2 total, 0 skipped, 0 failed" "$TMP/browser-on.out" \
    && pass "--install-browsers un-skips both" \
    || fail "--install-browsers did not un-skip: $(head -c 400 "$TMP/browser-on.out")"
fi

echo "== EVERY SKIP RULE has a fixture it alone skips, and a mutation that turns the probe red =="
# Census (derived from the runner's own tables, not from memory):
#   $ grep -E '^    id: "' scripts/gate-local.mjs   -> the id of every entry of SKIP_RULES and
#   JOB_SKIP_RULES. The loop below asserts that the set of ids in the runner equals the set
#   of ids this probe covers, so a rule added to the runner without a case here is a FAIL.
RULE_IDS_RUNNER="$(grep -E '^    id: "' "$RUNNER" | sed -E 's/^    id: "([^"]+)".*/\1/' | sort | tr '\n' ' ')"
RULE_IDS_PROBE="needs-browser os-install publishing-job secrets step-output-producer uses-action "
[ "$RULE_IDS_RUNNER" = "$RULE_IDS_PROBE" ] \
  && pass "rule ids in the runner == rule ids covered by this probe ($RULE_IDS_RUNNER)" \
  || fail "rule-id census drift: runner has [$RULE_IDS_RUNNER], probe covers [$RULE_IDS_PROBE]"

# Cases: "rule|fixture-file|reason-needle". The fixture's target step is named `target`.
RULE_CASES=()
# add_case <rule> <form> <needle> <yaml via stdin>
add_case() {
  local f="$TMP/rule-$1-$2.yml"
  cat >"$f"
  RULE_CASES+=("$1|$f|$3")
}
HDR='name: fixture
on: [push]
jobs:
  j:
    runs-on: ubuntu-latest
    steps:'

add_case uses-action checkout 'uses: actions/checkout@v4 — CI-runner provisioning' <<YML
$HDR
      - name: target
        uses: actions/checkout@v4
YML
add_case step-output-producer producer 'produces step output `prod`' <<YML
$HDR
      - name: target
        id: prod
        run: echo ok
      - name: consumer
        run: echo ok
        if: steps.prod.outputs.x == 'y'
YML
add_case secrets run 'needs secrets' <<YML
$HDR
      - name: target
        run: echo \${{ secrets.TOK }}
YML
add_case secrets env 'needs secrets' <<YML
$HDR
      - name: target
        run: echo hi
        env:
          T: \${{ secrets.TOK }}
YML
add_case publishing-job git-push 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: git push origin main
YML
add_case publishing-job gh-release 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: gh release create v1
YML
add_case publishing-job npm-publish 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: npm publish
YML
# The publish forms a runner, a wrapper or a global option hides from a plain
# `<manager> publish` / `git push` match. One case each, so one form lost is one FAIL.
publish_form() { # form command
  add_case publishing-job "$1" 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: |
          $2
YML
  landed "$TMP/rule-publishing-job-$1.yml" "$2" "publish form $1"
}
publish_form npx-changeset 'npx changeset publish'
publish_form npx-scoped-version 'npx --yes @changesets/cli@2 publish'
publish_form pnpm-dlx 'pnpm dlx lerna publish from-package'
publish_form yarn-dlx 'yarn dlx lerna publish'
publish_form bunx 'bunx changeset publish'
publish_form changeset-direct 'changeset publish'
publish_form binary-path './node_modules/.bin/changeset publish'
publish_form semantic-release 'npx semantic-release'
publish_form semantic-release-version 'npx -p semantic-release@24 semantic-release --branches main'
publish_form npm-unpublish 'npm unpublish @scope/pkg@1.0.0'
publish_form npm-dist-tag 'npm dist-tag add @scope/pkg@1.0.0 latest'
publish_form npm-deprecate 'npm --registry https://r.test deprecate @scope/pkg "old"'
publish_form git-dash-C 'git -C . push origin HEAD'
publish_form git-dash-c 'git -c user.name=bot -c user.email=b@x.test push origin HEAD'
publish_form git-long-options 'git --no-pager --git-dir .git --work-tree=. push'
publish_form git-subtree 'git subtree push --prefix docs origin gh-pages'
publish_form gh-options 'gh -R o/r release --repo o/r create v1'
publish_form gh-upload 'gh release upload v1 dist.tgz'
publish_form quoted-shell 'bash -c "git -C . push origin HEAD"'
publish_form substitution 'echo "$(npx changeset publish)"'
publish_form env-prefix 'NPM_CONFIG_PROVENANCE=true npx changeset publish'
publish_form after-chain 'pnpm build && npx changeset publish'
publish_form hash-in-quotes 'git tag -a v1 -m "release # 1" && git push --tags'
publish_form hash-in-single-quotes "echo 'a # b' ; npm publish"
publish_form quoted-env-value 'GIT_SSH_COMMAND="echo -i key" git push'
publish_form substitution-in-value 'OUT="$(npm publish)"'
publish_form redirect-no-space 'git push>log.txt'
publish_form escaped-name '\git push'
publish_form quoted-directory 'git -C "my dir" push origin HEAD'
add_case publishing-job continued-line 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: |
          npx changeset \\
            publish
YML
add_case needs-browser playwright 'drives headless Chromium' <<YML
$HDR
      - name: target
        run: pnpm exec playwright test
YML
add_case needs-browser storybook 'drives headless Chromium' <<YML
$HDR
      - name: target
        run: pnpm run test:storybook
YML
add_case os-install apt 'OS-level install' <<YML
$HDR
      - name: target
        run: apt-get install -y foo
YML
add_case os-install sudo 'OS-level install' <<YML
$HDR
      - name: target
        run: sudo true
YML
add_case os-install with-deps 'OS-level install' <<YML
$HDR
      - name: target
        run: pnpm exec playwright install --with-deps chromium
YML
add_case publishing-job job 'job `j` publishes to the remote' <<YML
$HDR
      - name: target
        run: exit 3
      - name: the-publish
        run: npm publish
YML

# case_holds <runner> <fixture> <needle> : 0 iff the step named `target` is printed as
# `--- SKIP <job>#<n> target` and the reason line right after it contains the needle.
case_holds() {
  local runner="$1" f="$2" needle="$3" out="$TMP/ch.out"
  node "$runner" --list --workflow "$f" "${HEAD_ARGS[@]}" >"$out" 2>&1
  awk -v n="$needle" '
    /^--- SKIP [^ ]+#[0-9]+ target$/ { want = 1; next }
    want { if (index($0, n)) ok = 1; want = 0 }
    END { exit ok ? 0 : 1 }' "$out"
}

# 1. Every fixture is skipped, with its rule'"'"'s printed reason, by the REAL runner.
for c in "${RULE_CASES[@]}"; do
  IFS='|' read -r rule f needle <<<"$c"
  landed "$f" "target" "$rule fixture" || continue
  case_holds "$RUNNER" "$f" "$needle" \
    && pass "($rule/$(basename "$f" .yml)) skipped with reason '$needle'" \
    || fail "($rule/$(basename "$f" .yml)) NOT skipped with reason '$needle': $(head -c 500 "$TMP/ch.out")"
done

# 1b. The words of a publish in a command that publishes nothing: the job still runs.
#     A skipped job is a gate nobody ran, so a match that is too wide has a cost too.
run_form() { # form command
  local f="$TMP/run-$1.yml" out="$TMP/run-$1.out"
  cat >"$f" <<YML
$HDR
      - name: target
        run: |
          $2
YML
  landed "$f" "$2" "run form $1" || return 0
  node "$RUNNER" --list --workflow "$f" "${HEAD_ARGS[@]}" >"$out" 2>&1
  if grep -qE '^--- WOULD RUN +[^ ]+#[0-9]+ target$' "$out"; then
    pass "(runs/$1) '$2' is not a publish"
  else
    fail "(runs/$1) '$2' was skipped: $(head -c 400 "$out")"
  fi
}
run_form stash-push 'git stash push -m wip'
run_form grep-push 'git -C . log --grep push'
run_form rg-text "rg 'npm publish' docs"
run_form comment-apostrophe "node a.mjs # don't npm publish"
run_form echo-text 'echo "npm publish runs on a tag"'
run_form comment 'node a.mjs # then npm publish'
run_form file-name 'node scripts/publish-check.mjs'
run_form script-name 'pnpm run publish:check'
run_form gh-read 'gh release view v1'
run_form directory-name 'mkdir -p publish && cp -r dist publish'
run_form commit-message 'git commit -m "publish the docs"'
run_form dist-tag-read 'npm dist-tag ls @scope/pkg'

# 2. Mutation per rule: disable ONLY that rule's predicate in a copy of the runner (the
#    copy lives in scripts/ so REPO_ROOT and the `yaml` import resolve), assert the
#    mutation landed on that rule's own block, then every case of that rule must go red.
echo "-- mutation table: rule | landed | red-on-every-case --"
for rule in $RULE_IDS_PROBE; do
  mut="$ROOT/scripts/.gate-local.mut-$rule.mjs"
  MUTS+=("$mut")
  sed -E "/^    id: \"$rule\",/,/^    test:/ s/^(    test: \(c\) =>)/\1 false, __orig: (c) =>/" "$RUNNER" >"$mut"
  idl="$(grep -nE "^    id: \"$rule\"," "$mut" | cut -d: -f1)"
  mutl="$(grep -nF 'test: (c) => false, __orig:' "$mut" | cut -d: -f1 | tr '\n' ' ')"
  nmut="$(grep -cF 'test: (c) => false, __orig:' "$mut")"
  # landed: exactly one line differs from the runner, it is the first `test:` after this rule's id.
  nd="$(diff "$RUNNER" "$mut" | grep -c '^>')"
  between="$(awk -v a="$idl" -v b="${mutl%% *}" 'NR>a && NR<b && /^    id: "/ {c++} END {print c+0}' "$mut")"
  if [ "$nmut" -eq 1 ] && [ "$nd" -eq 1 ] && [ -n "$idl" ] && [ "${mutl%% *}" -gt "$idl" ] && [ "$between" -eq 0 ]; then
    pass "mutation for '$rule' landed (runner line ${mutl%% *}, after id at line $idl, 1 line changed)"
  else
    fail "SETUP: mutation for '$rule' did not land cleanly (id line '$idl', mutated lines '$mutl', changed=$nd, other-ids-between=$between)"
    continue
  fi
  red=0; total=0
  for c in "${RULE_CASES[@]}"; do
    IFS='|' read -r r f needle <<<"$c"
    [ "$r" = "$rule" ] || continue
    total=$((total + 1))
    if case_holds "$mut" "$f" "$needle"; then
      fail "($rule/$(basename "$f" .yml)) still skipped with its reason although '$rule' is disabled — the rule is not what skips it"
    else
      red=$((red + 1))
    fi
  done
  [ "$total" -gt 0 ] && [ "$red" -eq "$total" ] \
    && pass "'$rule' disabled => $red/$total of its cases go red" \
    || fail "'$rule' disabled => only $red/$total of its cases go red"
done
if git -C "$ROOT" diff --quiet -- scripts/gate-local.mjs; then
  pass "restored: git diff --quiet -- scripts/gate-local.mjs (the mutations only ever touched copies)"
else
  fail "scripts/gate-local.mjs differs from the index after the mutation section"
fi

echo
echo "probe-gate-local: $PASSES passed, $FAILS failed"
[ "$FAILS" -eq 0 ]

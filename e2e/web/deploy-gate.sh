#!/usr/bin/env bash
# Offline tests of the only command GitHub's deployment key can run. The
# repository is a local one and its deploy-server.sh only records its call.
set -euo pipefail
umask 077
gate="$(cd "$(dirname "$0")/../.." && pwd)/scripts/web/deploy-gate.sh"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME="$work/home" ACTOGRAPH_GATE_SOURCE="$work/source" ACTOGRAPH_GATE_PAUSE=0.2
export GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.test
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.test
base="$HOME/actograph-web/prod"
mkdir -p "$base" "$HOME/actograph-web/test" "$work/source/scripts/web"
echo v1.2.3_web > "$base/current-tag"
echo web-v1.2.3-test > "$HOME/actograph-web/test/current-tag"

cd "$work/source"
git init --quiet --initial-branch=main
cat > scripts/web/deploy-server.sh <<'S'
set -euo pipefail
echo 'server detail that must stay on the server'
sleep "$(cat "$HOME/slow" 2>/dev/null || echo 0)"
[[ ! -e "$HOME/broken" ]] || exit 1
echo "$1 $PWD" >> "$HOME/calls"
echo "$1" > "$HOME/actograph-web/prod/current-tag"
S
git add . && git commit --quiet -m main
main=$(git rev-parse HEAD)
for tag in v1.2.2_web v1.2.4_web v1.2.4_desktop v1.10.0_desktop_web_desktop-test v2.0.0_web web-v3.0.0-test; do git tag "$tag"; done
git tag --annotate -m signed v1.11.0_web
git checkout --quiet -b other
git commit --quiet --allow-empty -m 'not on main'
aside=$(git rev-parse HEAD)
git tag v9.0.0_web
git checkout --quiet main
cd "$work"

ask() { SSH_ORIGINAL_COMMAND=$2 bash "$gate" "$1" > "$work/out" 2>&1; }
fail() { echo "$*" >&2; cat "$work/out" >&2; exit 1; }
refuse() {
    if ask "$1" "$2"; then fail "Expected a refusal: $1 / $2"; fi
    grep -q "^Refused: .*$3" "$work/out" || fail "Unexpected answer: $1 / $2"
    [[ ! -e "$HOME/calls" && ! -e "$work/pwned" ]] || fail "Something ran: $2"
}
install() {
    ask prod "deploy $1 $main" || fail "Expected $1 to be installed"
    [[ $(< "$base/current-tag") = "$1" ]] || fail "$1 not installed"
    if grep -q 'server detail\|/' "$work/out"; then fail 'Server details reached the public log'; fi
}

ask prod check || fail 'check refused'
grep -qx 'Ready. Installed: v1.2.3_web' "$work/out" || fail 'unexpected check answer'
for request in '' bash 'cat /etc/passwd' 'check ' "deploy v1.2.4_web" "deploy v1.2.4_web main" \
    "deploy v1.2.4_web $main; touch $work/pwned" "deploy \$(touch\${IFS}$work/pwned) $main" \
    "deploy v1.2.4_web $main"$'\n'"touch $work/pwned" "deploy ../../x $main" "deploy  v1.2.4_web $main" \
    "deploy --upload-pack=x$main" "deploy v1.2.4_web ${main:0:12}" "scp -t $work"; do
    refuse prod "$request" expected
done
refuse other check channel
refuse ../prod check channel
refuse prod "deploy --all $main" 'web tag'
refuse prod "deploy v1.2.4_desktop $main" 'web tag'
refuse prod "deploy web-v3.0.0-test $main" 'web tag'
refuse test "deploy v1.2.4_web $main" 'web tag'
refuse prod "deploy v1.2.2_web $main" 'not newer'
refuse prod "deploy v1.2.3_web_mobile $main" 'not newer'
refuse prod "deploy v1.2.5_web $main" 'cannot be read'
refuse prod "deploy v1.2.4_web $aside" 'another commit'
refuse prod "deploy v9.0.0_web $aside" 'not on main'
(
    exec 8>"$base/deploy-gate.lock"
    flock 8
    refuse prod "deploy v1.2.4_web $main" 'in progress'
)

ask prod "deploy v1.2.3_web $main" || fail 'The installed version is not an error'
[[ ! -e "$HOME/calls" ]] || fail 'The installed version was installed again'
install v1.2.4_web
install v1.10.0_desktop_web_desktop-test
install v1.11.0_web
[[ $(wc -l < "$HOME/calls") = 3 ]] || fail 'Unexpected number of deployments'

touch "$HOME/broken"
if ask prod "deploy v2.0.0_web $main"; then fail 'A failed deployment must fail the job'; fi
grep -q 'Failed: v2.0.0_web' "$work/out" || fail 'Unclear failure'
[[ $(< "$base/current-tag") = v1.11.0_web ]] || fail 'A failure changed the installed version'
rm "$HOME/broken"

# A lost connection stops the answer, not the deployment, and keeps the lock.
echo 2 > "$HOME/slow"
SSH_ORIGINAL_COMMAND="deploy v2.0.0_web $main" bash "$gate" prod 2> /dev/null | head -n 1 > /dev/null || true
if ask prod "deploy v2.0.0_web $main"; then fail 'Two deployments at once'; fi
grep -q 'in progress' "$work/out" || fail 'Missing lock'
for _ in {1..50}; do [[ $(< "$base/current-tag") != v2.0.0_web ]] || break; sleep 0.2; done
[[ $(< "$base/current-tag") = v2.0.0_web ]] || fail 'A lost connection interrupted the deployment'
echo 'Deployment gate checks passed'

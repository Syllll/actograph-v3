#!/bin/bash

# Check and publish the version history kept in changelog/X.Y.Z.json.
# bash scripts/changelog.sh check 3.1.16 [test|stable]
# bash scripts/changelog.sh check-tag v3.1.16_desktop-test
# bash scripts/changelog.sh feed _site/changelog.json
# bash scripts/changelog.sh notes 3.1.16
# The rules mirror packages/core/src/changelog/validate.ts: an entry accepted
# here must never be dropped by the application that reads the public feed.
# The feed holds every stable entry, but only the latest test entries: an
# application needs what follows its own version, and the site shows stable ones.

if [ -z "$BASH_VERSION" ]; then
    echo "This script must be run with bash, not sh" >&2
    exit 1
fi

set -euo pipefail

scriptDir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Tests point this to a temporary directory.
changelogDir=${CHANGELOG_DIR:-$scriptDir/../changelog}
# Test entries kept in the feed, most recent versions first.
feedTestEntries=30
# Installed applications stop reading the feed beyond 512 KiB
# (front/src-electron/changelog-feed.ts): fail here, well before that.
# Tests lower this limit.
feedMaxBytes=${CHANGELOG_FEED_MAX_BYTES:-$((400 * 1024))}

# Input: every JSON value of the file, slurped. Output: one problem per line.
# shellcheck disable=SC2016
problemsFilter='
# Code points, compared as numbers to match JavaScript whatever the regex engine.
def in_range($first; $last): . >= $first and . <= $last;
# What String.prototype.trim() removes.
def is_space:
  in_range(9; 13) or in_range(8192; 8202) or
  IN(32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279);
# C0 and C1 controls, line separators, bidirectional embeddings and isolates.
def is_forbidden:
  . < 32 or in_range(127; 159) or in_range(8232; 8238) or in_range(8294; 8297);
# String.length in JavaScript: UTF-16 code units.
def utf16_length: map(if . > 65535 then 2 else 1 end) | add;
def line($path; $max):
  if type != "string" then "\($path) must be a string"
  else explode |
    if . == [] or (first | is_space) or (last | is_space) then "\($path) must not be empty or padded"
    # jq reads broken UTF-8 as U+FFFD, not always as many as JavaScript does.
    elif any(.[]; . == 65533) then "\($path) must be valid UTF-8 text"
    elif utf16_length > $max then "\($path) must not exceed \($max) characters"
    elif any(.[]; is_forbidden) then "\($path) must be a single line of plain text"
    else empty end
  end;
def lines($path; $items; $max):
  if type != "array" then "\($path) must be a list"
  else
    (if length > $items then "\($path) must not exceed \($items) items" else empty end),
    (to_entries[] | .key as $i | .value | line("\($path)[\($i)]"; $max))
  end;
def unknown($known; $path):
  (keys_unsorted - $known)[] | "\($path)\(.) is not a known field";
def text($lang):
  if type != "object" then "\($lang) must be an object"
  else
    unknown(["title", "summary", "details"]; "\($lang)."),
    (.title | line("\($lang).title"; 80)),
    (.summary | lines("\($lang).summary"; 6; 240)),
    (if .summary == [] then "\($lang).summary must not be empty" else empty end),
    (.details |
      if type != "object" then "\($lang).details must be an object"
      else
        unknown(["added", "improved", "fixed"]; "\($lang).details."),
        (to_entries[] | select(.key | IN("added", "improved", "fixed")) |
          .key as $kind | .value | lines("\($lang).details.\($kind)"; 30; 320))
      end)
  end;
def real_date:
  type == "string" and test("\\A[0-9]{4}-[0-9]{2}-[0-9]{2}\\z") and
  (. as $date | try (strptime("%Y-%m-%d") | mktime | strftime("%Y-%m-%d") == $date) catch false);
if length != 1 or (.[0] | type) != "object" then "the file must contain one JSON object"
else .[0] |
  unknown(["version", "date", "channel", "fr", "en"]; ""),
  (if .version != $version then "version must be \"\($version)\", like the file name" else empty end),
  (if .date | real_date then empty else "date must be a real date written YYYY-MM-DD" end),
  (if .channel | IN("test", "stable") then empty else "channel must be \"test\" or \"stable\"" end),
  (.fr | text("fr")),
  (.en | text("en"))
end'

is_version() {
    local part='(0|[1-9][0-9]{0,5})'
    [[ "$1" =~ ^$part\.$part\.$part$ ]]
}

check_entry() {
    local version="$1" channel="${2:-test}" file problems
    if ! is_version "$version"; then
        echo "Invalid version: $version (expected X.Y.Z)" >&2
        return 1
    fi
    if [[ "$channel" != test && "$channel" != stable ]]; then
        echo "Invalid channel: $channel (expected test or stable)" >&2
        return 1
    fi
    file="$changelogDir/$version.json"
    if [[ ! -f "$file" ]]; then
        echo "No changelog for version $version." >&2
        echo "Create changelog/$version.json with \"channel\": \"$channel\" (format: changelog/README.md)." >&2
        return 1
    fi
    # jq skips a byte order mark, JSON.parse in the application build does not.
    if [[ $(head -c 3 "$file" | od -An -tx1 | tr -d ' \n') = efbbbf ]]; then
        echo "changelog/$version.json starts with a byte order mark (BOM). Save it as UTF-8 without BOM." >&2
        return 1
    fi
    if ! problems=$(jq -rs --arg version "$version" "$problemsFilter" "$file"); then
        echo "changelog/$version.json could not be read as JSON. Fix its syntax (format: changelog/README.md)." >&2
        return 1
    fi
    if [[ -n "$problems" ]]; then
        echo "changelog/$version.json is invalid. Fix it (format: changelog/README.md):" >&2
        printf '%s\n' "$problems" | sed 's/^/  - /' >&2
        return 1
    fi
    if [[ "$channel" = stable && $(jq -r .channel "$file") != stable ]]; then
        echo "changelog/$version.json is a test entry, but the stable desktop and the web need a \"stable\" one." >&2
        echo "Choose a new version number and write its own stable entry (see changelog/README.md)." >&2
        return 1
    fi
}

check_tag() {
    local tag="$1"
    # shellcheck source=release-tag.sh
    source "$scriptDir/release-tag.sh"
    if ! parse_release_tag "$tag"; then
        echo "Cannot check the changelog of tag $tag" >&2
        return 1
    fi
    if [[ "$RELEASE_WEB" = true ||
          ( "$RELEASE_DESKTOP_STABLE" = true && "$RELEASE_CANAL" != preprod ) ]]; then
        check_entry "$RELEASE_VERSION" stable || return 1
    elif [[ "$RELEASE_DESKTOP" = true ]]; then
        check_entry "$RELEASE_VERSION" test || return 1
    else
        echo "No changelog required for mobile tag $tag"
        return 0
    fi
    echo "Changelog ready for $tag"
}

write_feed() {
    local output="$1" file feed bytes failed=false
    local -a files
    shopt -s nullglob
    files=("$changelogDir"/*.json)
    if [[ ${#files[@]} -eq 0 ]]; then
        echo "No changelog entry found in $changelogDir" >&2
        return 1
    fi
    for file in "${files[@]}"; do
        check_entry "$(basename "$file" .json)" || failed=true
    done
    [[ "$failed" = false ]] || return 1
    feed=$(jq -cs --argjson testEntries "$feedTestEntries" '
def by_version: sort_by(.version | split(".") | map(tonumber)) | reverse;
{schema: 1, entries: (
  map(select(.channel == "stable")) +
  (map(select(.channel == "test")) | by_version | .[:$testEntries])
  | by_version)}' "${files[@]}") || return 1
    bytes=$(printf '%s\n' "$feed" | wc -c)
    if (( bytes > feedMaxBytes )); then
        echo "The changelog feed is too large: $((bytes)) bytes, limit $feedMaxBytes." >&2
        echo "Applications would ignore it. Shorten old entries or lower feedTestEntries in scripts/changelog.sh." >&2
        return 1
    fi
    printf '%s\n' "$feed" > "$output"
}

write_notes() {
    check_entry "$1" || return 1
    # Entries are plain text: escape what GitHub would read as Markdown or HTML.
    # GitHub finds @name and #123 after rendering, where a backslash is already
    # gone: only an invisible zero-width space keeps them from becoming links.
    jq -r '
def plain:
  gsub("(?<c>[\\\\`*_<>\\[\\]#])"; "\\\(.c)") |
  gsub("(?<c>(?<![A-Za-z0-9_])@(?=[A-Za-z0-9])|#(?=[0-9]))"; "\(.c)&#8203;");
# A leading "+ ", "- " or "1. " would open a nested list.
def item: plain | sub("^(?<n>[0-9]*)(?<c>[-+]|(?<=[0-9])[.)])"; "\(.n)\\\(.c)");
def bullets: map("- " + item) | join("\n");
def section($title): if length > 0 then "### \($title)\n\n\(bullets)" else empty end;
def text($added; $improved; $fixed):
  [ "## \(.title | plain)",
    (.summary | bullets),
    (.details | (.added // [] | section($added)),
                (.improved // [] | section($improved)),
                (.fixed // [] | section($fixed)))
  ] | join("\n\n");
[ (.fr | text("Nouveautés"; "Améliorations"; "Corrections")),
  "---",
  (.en | text("What’s new"; "Improvements"; "Fixes"))
] | join("\n\n")' "$changelogDir/$1.json"
}

usage() {
    echo "Usage: bash scripts/changelog.sh {check X.Y.Z [test|stable] | check-tag TAG | feed FILE | notes X.Y.Z}" >&2
    exit 1
}

command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

case "${1:-}:$#" in
    check:2|check:3)
        check_entry "$2" "${3:-test}"
        echo "changelog/$2.json is valid"
        ;;
    check-tag:2) check_tag "$2" ;;
    feed:2) write_feed "$2" ;;
    notes:2) write_notes "$2" ;;
    *) usage ;;
esac

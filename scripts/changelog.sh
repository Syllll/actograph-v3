#!/bin/bash

# Check and publish the version history kept in changelog/X.Y.Z.json.
# bash scripts/changelog.sh check 3.1.16 [test|stable]
# bash scripts/changelog.sh check-tag v3.1.16_desktop-test
# bash scripts/changelog.sh feed _site/changelog.json
# bash scripts/changelog.sh notes 3.1.16
# The rules mirror packages/core/src/changelog/validate.ts: an entry accepted
# here must never be dropped by the application that reads the public feed.

if [ -z "$BASH_VERSION" ]; then
    echo "This script must be run with bash, not sh" >&2
    exit 1
fi

set -euo pipefail

scriptDir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Tests point this to a temporary directory.
changelogDir=${CHANGELOG_DIR:-$scriptDir/../changelog}

# Input: every JSON value of the file, slurped. Output: one problem per line.
# shellcheck disable=SC2016
problemsFilter='
def line($path; $max):
  if type != "string" then "\($path) must be a string"
  elif . == "" or test("\\A\\s|\\s\\z") then "\($path) must not be empty or padded"
  elif length > $max then "\($path) must not exceed \($max) characters"
  elif test("[\\x00-\\x1f\\x7f]") then "\($path) must be a single line of plain text"
  else empty end;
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
    local output="$1" file failed=false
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
    jq -s '{schema: 1, entries: (sort_by(.version | split(".") | map(tonumber)) | reverse)}' \
        "${files[@]}" > "$output"
}

write_notes() {
    check_entry "$1" || return 1
    # Entries are plain text: escape what GitHub would read as Markdown or HTML.
    jq -r '
def plain: gsub("(?<c>[\\\\`*_<>\\[\\]])"; "\\\(.c)");
def bullets: map("- " + plain) | join("\n");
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

#!/bin/bash

# New tags: web-vX.Y.Z-{test|prod} and desktop-vX.Y.Z-test.
# Preview without creating a tag: bash scripts/release-tag.sh format test web 3.1.4
# Legacy release tags: {prod|preprod}-vX.Y.Z[-desktop|-mobile|-android|-ios|-desktop-mobile]
#
# A tag without a target suffix means desktop only.
#   prod-v0.0.1                 -> desktop
#   prod-v0.0.1-desktop         -> desktop
#   prod-v0.0.1-mobile          -> Android and iOS
#   prod-v0.0.1-android         -> Android only
#   prod-v0.0.1-ios             -> iOS only
#   preprod-v0.0.1-desktop-mobile -> desktop, Android and iOS
#
# Usage:
#   bash scripts/release-tag.sh parse prod-v0.0.1
# Prints KEY=value lines: CANAL, VERSION, DESKTOP, MOBILE, ANDROID, IOS, TARGETS

parse_release_tag() {
    local tag="$1"
    local canal version suffix

    # New channels are deliberately outside the legacy prod/preprod glob.
    # Require explicit destinations and canonical version numbers for them.
    local semver='(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
    if [[ "$tag" =~ ^(web|desktop)-v($semver)-(test|prod)$ ]]; then
        suffix="${BASH_REMATCH[1]}"
        version="${BASH_REMATCH[2]}"
        canal="${BASH_REMATCH[6]}"
        if [[ "$suffix" = desktop && "$canal" != test ]]; then
            echo "Stable desktop uses prod-vX.Y.Z" >&2
            return 1
        fi
    elif [[ "$tag" =~ ^(prod|preprod)-v([0-9]+)\.([0-9]+)\.([0-9]+)(-(desktop-mobile|desktop|mobile|android|ios))?$ ]]; then
        canal="${BASH_REMATCH[1]}"
        version="${BASH_REMATCH[2]}.${BASH_REMATCH[3]}.${BASH_REMATCH[4]}"
        suffix="${BASH_REMATCH[6]}"
    else
        echo "Invalid release tag: $tag" >&2
        return 1
    fi

    RELEASE_CANAL="$canal"
    RELEASE_VERSION="$version"
    RELEASE_WEB=false
    RELEASE_DESKTOP=false
    RELEASE_MOBILE=false
    RELEASE_ANDROID=false
    RELEASE_IOS=false

    case "$suffix" in
        web)
            RELEASE_WEB=true
            RELEASE_TARGETS="web"
            ;;
        ""|desktop)
            RELEASE_DESKTOP=true
            RELEASE_TARGETS="desktop"
            ;;
        mobile)
            RELEASE_MOBILE=true
            RELEASE_ANDROID=true
            RELEASE_IOS=true
            RELEASE_TARGETS="mobile"
            ;;
        android)
            RELEASE_MOBILE=true
            RELEASE_ANDROID=true
            RELEASE_TARGETS="android"
            ;;
        ios)
            RELEASE_MOBILE=true
            RELEASE_IOS=true
            RELEASE_TARGETS="ios"
            ;;
        desktop-mobile)
            RELEASE_DESKTOP=true
            RELEASE_MOBILE=true
            RELEASE_ANDROID=true
            RELEASE_IOS=true
            RELEASE_TARGETS="desktop-mobile"
            ;;
        *)
            echo "Invalid release target in tag: $tag" >&2
            return 1
            ;;
    esac
}

# Return 0 when the tag ships the given target (desktop, mobile, android or ios).
tag_includes_target() {
    local tag="$1"
    local target="$2"

    parse_release_tag "$tag" || return 1

    if [ "$target" = "web" ] && [ "$RELEASE_WEB" = true ]; then
        return 0
    fi
    if [ "$target" = "desktop" ] && [ "$RELEASE_DESKTOP" = true ]; then
        return 0
    fi
    if [ "$target" = "mobile" ] && [ "$RELEASE_MOBILE" = true ]; then
        return 0
    fi
    if [ "$target" = "android" ] && [ "$RELEASE_ANDROID" = true ]; then
        return 0
    fi
    if [ "$target" = "ios" ] && [ "$RELEASE_IOS" = true ]; then
        return 0
    fi
    return 1
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    if [ -z "$BASH_VERSION" ]; then
        echo "This script must be run with bash, not sh" >&2
        exit 1
    fi

    case "${1:-}" in
        format)
            [[ $# -eq 4 ]] || { echo "Usage: $0 format CHANNEL TARGET X.Y.Z" >&2; exit 1; }
            case "$2/$3" in
                prod/web|test/web|test/desktop) tag="$3-v$4-$2" ;;
                prod/desktop|preprod/desktop) tag="$2-v$4" ;;
                prod/mobile|prod/ios|prod/android|prod/desktop-mobile|preprod/mobile|preprod/ios|preprod/android|preprod/desktop-mobile)
                    tag="$2-v$4-$3" ;;
                test/mobile|test/android|test/ios) tag="preprod-v$4-$3" ;;
                *) echo "Unsupported channel/target" >&2; exit 1 ;;
            esac
            parse_release_tag "$tag" || exit 1
            [[ "$RELEASE_VERSION" = "$4" && "$RELEASE_TARGETS" = "$3" ]] || exit 1
            echo "$tag"
            ;;
        parse)
            if [ "$#" -ne 2 ]; then
                echo "Usage: bash scripts/release-tag.sh parse TAG" >&2
                exit 1
            fi
            parse_release_tag "$2" || exit 1
            echo "CANAL=$RELEASE_CANAL"
            echo "VERSION=$RELEASE_VERSION"
            echo "WEB=$RELEASE_WEB"
            echo "DESKTOP=$RELEASE_DESKTOP"
            echo "MOBILE=$RELEASE_MOBILE"
            echo "ANDROID=$RELEASE_ANDROID"
            echo "IOS=$RELEASE_IOS"
            echo "TARGETS=$RELEASE_TARGETS"
            ;;
        *)
            echo "Usage: bash scripts/release-tag.sh parse TAG" >&2
            exit 1
            ;;
    esac
fi

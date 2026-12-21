#!/bin/bash

# vX.Y.Z_target[_target...] selects independent destinations in any order.
# Example: bash scripts/release-tag.sh parse v3.1.6_mobile_desktop-test_web
# The older prod/preprod, desktop-v and web-v forms remain supported.
parse_release_tag() {
    local tag="$1" target destinations
    local semver='(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
    local -a targets
    RELEASE_CANAL='' # Legacy tags only. Never infer a common channel for a list.
    RELEASE_WEB=false
    RELEASE_WEB_CHANNEL=''
    RELEASE_DESKTOP=false
    RELEASE_DESKTOP_STABLE=false
    RELEASE_DESKTOP_TEST=false
    RELEASE_MOBILE=false
    RELEASE_MOBILE_CHANNEL=''
    RELEASE_ANDROID=false
    RELEASE_IOS=false

    if [[ "$tag" =~ ^v($semver)_([a-z-]+(_[a-z-]+)*)$ ]]; then
        RELEASE_VERSION="${BASH_REMATCH[1]}"
        RELEASE_TARGETS="${BASH_REMATCH[5]}"
        destinations="$RELEASE_TARGETS"
    elif [[ "$tag" =~ ^(web|desktop)-v($semver)-(test|prod)$ ]]; then
        RELEASE_TARGETS="${BASH_REMATCH[1]}"
        RELEASE_VERSION="${BASH_REMATCH[2]}"
        RELEASE_CANAL="${BASH_REMATCH[6]}"
        destinations="$RELEASE_TARGETS"
        if [[ "$destinations" = desktop ]]; then
            [[ "$RELEASE_CANAL" = test ]] || return 1
            destinations=desktop-test
        fi
    elif [[ "$tag" =~ ^(prod|preprod)-v([0-9]+)\.([0-9]+)\.([0-9]+)(-(desktop-mobile|desktop|mobile|android|ios))?$ ]]; then
        RELEASE_CANAL="${BASH_REMATCH[1]}"
        RELEASE_VERSION="${BASH_REMATCH[2]}.${BASH_REMATCH[3]}.${BASH_REMATCH[4]}"
        RELEASE_TARGETS="${BASH_REMATCH[6]:-desktop}"
        destinations="${RELEASE_TARGETS/desktop-mobile/desktop_mobile}"
    else
        echo "Invalid release tag: $tag" >&2
        return 1
    fi

    IFS=_ read -r -a targets <<< "$destinations"
    for target in "${targets[@]}"; do
        case "$target" in
            web)
                [[ "$RELEASE_WEB" = false ]] || return 1
                RELEASE_WEB=true
                RELEASE_WEB_CHANNEL="${RELEASE_CANAL:-prod}"
                ;;
            desktop)
                [[ "$RELEASE_DESKTOP_STABLE" = false ]] || return 1
                RELEASE_DESKTOP_STABLE=true
                RELEASE_DESKTOP=true
                ;;
            desktop-test)
                [[ "$RELEASE_DESKTOP_TEST" = false ]] || return 1
                RELEASE_DESKTOP_TEST=true
                RELEASE_DESKTOP=true
                ;;
            mobile|android|ios)
                if [[ "$target" != ios ]]; then
                    [[ "$RELEASE_ANDROID" = false ]] || return 1
                    RELEASE_ANDROID=true
                fi
                if [[ "$target" != android ]]; then
                    [[ "$RELEASE_IOS" = false ]] || return 1
                    RELEASE_IOS=true
                fi
                RELEASE_MOBILE=true
                RELEASE_MOBILE_CHANNEL="${RELEASE_CANAL:-prod}"
                ;;
            *)
                echo "Unknown release target: $target" >&2
                return 1
                ;;
        esac
    done
    # The mobile build number reserves two digits each for minor and patch.
    if [[ -z "$RELEASE_CANAL" && "$RELEASE_MOBILE" = true &&
          ! "$RELEASE_VERSION" =~ ^[0-9]+\.[0-9]{1,2}\.[0-9]{1,2}$ ]]; then
        echo "Mobile minor and patch must be below 100" >&2
        return 1
    fi
}

# Query a specific destination, including mobile aliases.
tag_includes_target() {
    parse_release_tag "$1" || return 1
    case "$2" in
        web) [[ "$RELEASE_WEB" = true ]] ;;
        desktop) [[ "$RELEASE_DESKTOP_STABLE" = true ]] ;;
        desktop-test) [[ "$RELEASE_DESKTOP_TEST" = true ]] ;;
        mobile) [[ "$RELEASE_MOBILE" = true ]] ;;
        android) [[ "$RELEASE_ANDROID" = true ]] ;;
        ios) [[ "$RELEASE_IOS" = true ]] ;;
        *) return 1 ;;
    esac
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
            if [[ -n "$RELEASE_CANAL" ]]; then echo "CANAL=$RELEASE_CANAL"; fi
            echo "WEB_CHANNEL=$RELEASE_WEB_CHANNEL"
            echo "MOBILE_CHANNEL=$RELEASE_MOBILE_CHANNEL"
            echo "DESKTOP_STABLE=$RELEASE_DESKTOP_STABLE"
            echo "DESKTOP_TEST=$RELEASE_DESKTOP_TEST"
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

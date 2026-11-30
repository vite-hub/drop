#!/usr/bin/env bash
set -euo pipefail

tag=extension-beta
title="Drop Beta $VERSION"
notes="$RUNNER_TEMP/notes.md"
assets=("drop-beta-$VERSION-chrome.zip" "drop-beta-$VERSION-sources.zip")
has_release=false
if gh release view "$tag" >/dev/null; then has_release=true; fi

firefox_url=
if [[ -f updates.json ]]; then
  xpi="drop-beta-$VERSION-${GITHUB_RUN_ATTEMPT}-firefox.xpi"
  archive="extension-beta-firefox-$VERSION"
  firefox_url=$(jq -er '.addons[].updates[-1].update_link' updates.json)
  test "$firefox_url" = "https://github.com/$GITHUB_REPOSITORY/releases/download/$archive/$xpi"
  test -f "$xpi"
  if gh release view "$archive" >/dev/null; then
    gh release upload "$archive" "$xpi"
  else
    gh release create "$archive" --prerelease --latest=false --target "$GITHUB_SHA" \
      --title "Drop Beta $VERSION for Firefox" --notes "Signed Firefox packages for Drop Beta $VERSION." "$xpi"
  fi
elif [[ "$has_release" = true ]]; then
  if gh release view "$tag" --json assets --jq '.assets[].name' | grep -Fx updates.json >/dev/null; then
    firefox_url=$(gh release download "$tag" --pattern updates.json --output - | jq -er '.addons[].updates[-1].update_link')
  fi
fi
if [[ -n "$firefox_url" ]]; then
  printf '\n[Install the signed Firefox beta](%s)\n' "$firefox_url" >> "$notes"
fi

if [[ "$has_release" = false ]]; then
  if [[ -f updates.json ]]; then assets+=(updates.json); fi
  gh release create "$tag" --prerelease --latest=false --target "$GITHUB_SHA" \
    --title "$title" --notes-file "$notes" "${assets[@]}"
  exit
fi

gh release upload "$tag" "${assets[@]}" --clobber
if [[ -f updates.json ]]; then
  staged="updates-$VERSION.json"
  cp updates.json "$staged"
  gh release upload "$tag" "$staged" --clobber

  release_assets=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" --jq '.assets[] | [.name, .url] | @tsv')
  asset_url() { awk -F '\t' -v name="$1" '$1 == name { print $2 }' <<< "$release_assets"; }
  old_url=$(asset_url updates.json)
  new_url=$(asset_url "$staged")
  test -n "$new_url"
  if [[ -n "$old_url" ]]; then
    gh api --method PATCH "$old_url" -f "name=updates-previous-$VERSION.json" --silent
  fi
  if ! gh api --method PATCH "$new_url" -f name=updates.json --silent; then
    if [[ -n "$old_url" ]]; then
      gh api --method PATCH "$old_url" -f name=updates.json --silent
    fi
    exit 1
  fi
fi

gh release edit "$tag" --title "$title" --notes-file "$notes"
gh api --method PATCH "repos/$GITHUB_REPOSITORY/git/refs/tags/$tag" -f "sha=$GITHUB_SHA" -F force=true --silent

if asset_names=$(gh release view "$tag" --json assets --jq '.assets[].name'); then
  while IFS= read -r asset; do
    case "$asset" in
      "${assets[0]}"|"${assets[1]}"|updates.json) continue ;;
      drop-beta-*-chrome.zip|drop-beta-*-sources.zip) ;;
      updates-*.json) [[ -f updates.json ]] || continue ;;
      *) continue ;;
    esac
    gh release delete-asset "$tag" "$asset" --yes || echo "Could not prune beta asset: $asset" >&2
  done <<< "$asset_names"
fi

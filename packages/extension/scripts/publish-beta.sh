#!/usr/bin/env bash
set -euo pipefail

tag=extension-beta
title="Drop Beta $VERSION"
notes="$RUNNER_TEMP/notes.md"
assets=("drop-beta-$VERSION-chrome.zip" "drop-beta-$VERSION-sources.zip")
if [[ -f updates.json ]]; then
  assets+=("drop-beta-$VERSION-${GITHUB_RUN_ATTEMPT}-firefox.xpi")
fi

if ! gh release view "$tag" >/dev/null; then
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

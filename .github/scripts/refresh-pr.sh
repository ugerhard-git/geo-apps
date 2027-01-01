#!/usr/bin/env bash
# Open a pull request with the files a workflow changed in one folder.
#
#   refresh-pr.sh <folder> <branch> <title> <body>
#
# The branch starts from main as it is now, not from the commit the workflow
# began on. A refresh can run for hours, and main may move meanwhile; a
# branch from the old commit would look to GitHub as if it undid everything
# main gained since, workflow files included, and GitHub refuses to let a
# workflow push changes to workflow files.
#
# Needs GH_TOKEN and GITHUB_REPOSITORY, as a workflow step has.
#
# All of it is one function, read whole before it runs: switching to the
# latest main can replace this very file, and bash reads a script as it goes.
set -euo pipefail

main() {
local folder="$1"
local branch="$2"
local title="$3"
local body="$4"
# REFRESH_REMOTE is for testing the script against a local repository.
local remote="${REFRESH_REMOTE:-https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git}"
local changes keep status path

# What changed in the folder, against the commit the workflow checked out:
# status, not diff, so a new file (a country seen for the first time) counts.
git add -A -- "$folder"
changes="$(git diff --cached --name-status --no-renames -- "$folder")"
if [ -z "$changes" ]; then
  echo "No changes."
  exit 0
fi

# Keep the changed files aside.
keep="$(mktemp -d)"
while IFS=$'\t' read -r status path; do
  case "$status" in
    A | M)
      mkdir -p "$keep/$(dirname "$path")"
      cp -p -- "$path" "$keep/$path"
      ;;
  esac
done <<< "$changes"

# Start again from main as it is now, and put them back.
git fetch --quiet --no-tags --depth=1 "$remote" main
git reset --hard --quiet
git clean -fdq -- "$folder"
git switch --quiet --force-create "$branch" FETCH_HEAD
while IFS=$'\t' read -r status path; do
  case "$status" in
    A | M)
      mkdir -p "$(dirname "$path")"
      cp -p -- "$keep/$path" "$path"
      ;;
    D) git rm --quiet --ignore-unmatch -- "$path" ;;
  esac
done <<< "$changes"

git add -A -- "$folder"
if git diff --cached --quiet -- "$folder"; then
  echo "No changes against the latest main."
  exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit --quiet -m "$title"
git push --quiet "$remote" "$branch"
gh pr create --base main --head "$branch" --title "$title" --body "$body" ||
  echo "::warning::Couldn't open the pull request. Enable Settings → Actions → General → 'Allow GitHub Actions to create and approve pull requests', or open one from the $branch branch."
}

main "$@"
exit

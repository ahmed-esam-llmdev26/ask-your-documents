#!/usr/bin/env bash
# Rewrite author and committer name/email across the whole history.
# Usage:
#   NEW_NAME="Ahmed Esam" NEW_EMAIL="ahmed@example.com" scripts/set-author.sh
set -euo pipefail
export NEW_NAME="${NEW_NAME:-Ahmed Esam}"
export NEW_EMAIL="${NEW_EMAIL:-ahmed-esam@placeholder.dev}"
git filter-branch -f --env-filter '
export GIT_AUTHOR_NAME="$NEW_NAME"
export GIT_AUTHOR_EMAIL="$NEW_EMAIL"
export GIT_COMMITTER_NAME="$NEW_NAME"
export GIT_COMMITTER_EMAIL="$NEW_EMAIL"
' -- --all
echo "History rewritten as $NEW_NAME <$NEW_EMAIL>."

#!/bin/bash
# What the other contributor is up to (run at the start of every session, see CLAUDE.md "Working together").
# Shows: open pull requests (drafts = work in progress), branches, the newest commits on main you don't have yet,
# and every "Working on:" line in changes/*.md. Needs git; uses the GitHub CLI (gh) when it's available.
cd "$(dirname "$0")/.." || exit 1
REPO=doggycheeks/smashball
GH=$(command -v gh || ls ~/.local/bin/gh 2>/dev/null)
git fetch -q origin 2>/dev/null
echo "== Open pull requests (draft = still being worked on)"
if [ -n "$GH" ]; then
  "$GH" pr list --repo "$REPO" --state open --json number,title,author,isDraft,headRefName,updatedAt \
    -q '.[] | "#\(.number) \(if .isDraft then "[DRAFT] " else "" end)\(.title)  (\(.author.login), branch \(.headRefName), updated \(.updatedAt))"' || echo "(gh not signed in)"
else echo "(GitHub CLI not installed: see https://github.com/$REPO/pulls)"; fi
echo; echo "== Branches on GitHub"
git branch -r --format='%(refname:short)  last commit %(committerdate:relative) by %(authorname)' | grep -v -E '^origin( |/HEAD)'
echo; echo "== New on main since your copy (git pull --rebase to get them)"
git log --oneline --format='%h %an %ar  %s' HEAD..origin/main | head -20
[ -z "$(git log --oneline HEAD..origin/main)" ] && echo "(nothing new)"
echo; echo "== Working on (from the change logs, newest copy on GitHub)"
for f in $(git ls-tree --name-only origin/main changes/ 2>/dev/null | grep -v README); do
  git show "origin/main:$f" 2>/dev/null | grep -i "^Working on:" | sed "s|^|$(basename "$f" .md): |"
done

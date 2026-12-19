#!/usr/bin/env bash
# Copy the canonical ai-review package into another repository.
#
#   ./sync.sh /path/to/other-repo
#
# Copies only shared files listed in MANIFEST.sha256. Each repo keeps its own
# ai-review.config.json (not overwritten unless you pass --with-config).
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
dest="${1:?usage: sync.sh /path/to/target-repo}"
tgt="$dest/scripts/ci/ai-review"
mkdir -p "$tgt"
while read -r _ file; do
  [ -n "$file" ] || continue
  install -m 0644 "$src/$file" "$tgt/$file"
done < <(grep -E '^[0-9a-f]{64}  ' "$src/MANIFEST.sha256")
if [ "${2:-}" = "--with-config" ] && [ -f "$src/ai-review.config.json" ]; then
  install -m 0644 "$src/ai-review.config.json" "$tgt/ai-review.config.json"
fi
echo "Synced $(grep -c '^[0-9a-f]' "$src/MANIFEST.sha256") files to $tgt"

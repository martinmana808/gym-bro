#!/bin/bash
# What launchd runs. With no arguments (the old 04:05 job): yesterday's block
# into "Life data/Gym-bro.md", plus a re-check of the 7 days before it in case
# data arrived late. With --live (every minute, see
# com.martinmana.gym-bro.lifedata.plist): a session's block as soon as he
# finishes it, and the same nightly re-check once a day after 04:05.
#
# launchd gives a job almost no environment, so neither `node` nor the repo's
# directory can be assumed — both are worked out here.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO" || exit 1

NODE="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE" ]; then
  for candidate in \
    /opt/homebrew/opt/node@20/bin/node \
    /opt/homebrew/bin/node \
    /usr/local/bin/node; do
    if [ -x "$candidate" ]; then NODE="$candidate"; break; fi
  done
fi
if [ -z "$NODE" ]; then
  echo "[lifedata] $(date '+%Y-%m-%d %H:%M:%S') no node found — nothing written"
  exit 1
fi

# --live runs every minute and says something only when it writes or fails.
case " $* " in
  *" --live "*) ;;
  *) echo "[lifedata] $(date '+%Y-%m-%d %H:%M:%S') run" ;;
esac
exec "$NODE" "$REPO/scripts/lifedata.mjs" "$@"

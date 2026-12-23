#!/bin/sh
# Finds Node.js on macOS / Linux for the OneThingAI plugin (Claude). Read-only: changes nothing.
# Run: sh find-node.sh
# Prints KEY=value lines: ON_PATH (node found on PATH), FOUND (best node), VERSION, OK (Node 20+), CANDIDATE (every node seen).
SEEN=''
add() {
  [ -n "$1" ] && [ -x "$1" ] && [ ! -d "$1" ] || return 0
  case "
$SEEN
" in *"
$1
"*) return 0 ;; esac
  SEEN="$SEEN
$1"
}
# Every match of a glob; IFS is a newline so folders with spaces (Application Support) stay whole.
addall() {
  OLD_IFS=$IFS
  IFS='
'
  for candidate in $1; do add "$candidate"; done
  IFS=$OLD_IFS
}

ON_PATH=$(command -v node 2>/dev/null)
add "$ONETHINGAI_NODE"
add "$ON_PATH"
# A login shell sees the PATH set in the user's profile, which apps opened from the Dock or Finder may miss.
add "$("${SHELL:-/bin/sh}" -lc 'command -v node' 2>/dev/null)"
add /opt/homebrew/bin/node
add /usr/local/bin/node
add /usr/bin/node
add "$HOME/.volta/bin/node"
addall "$HOME/.nvm/versions/node/*/bin/node"
addall "$HOME/.local/share/fnm/node-versions/*/installation/bin/node"
addall "$HOME/Library/Application Support/fnm/node-versions/*/installation/bin/node"
addall "$HOME/.asdf/installs/nodejs/*/bin/node"
addall "$HOME/.local/share/mise/installs/node/*/bin/node"
addall "$HOME/.workbuddy/binaries/node/versions/*/bin/node"
addall "$HOME/.codebuddy/binaries/node/versions/*/bin/node"

BEST=''; BEST_VERSION=''
OLD_IFS=$IFS
IFS='
'
for candidate in $SEEN; do
  [ -n "$candidate" ] || continue
  version=$("$candidate" --version 2>/dev/null | head -n 1)
  echo "CANDIDATE=$candidate $version"
  major=$(printf '%s' "$version" | sed -n 's/^v\([0-9][0-9]*\)\..*/\1/p')
  if [ -z "$BEST" ] && [ -n "$major" ] && [ "$major" -ge 20 ]; then BEST=$candidate; BEST_VERSION=$version; fi
done
IFS=$OLD_IFS
# fnm gives each terminal a short-lived link (fnm_multishells/<id>/...) that disappears when the terminal
# closes: report the real file behind it, so the path saved for ONETHINGAI_NODE keeps working.
case $BEST in *fnm_multishells*)
  REAL=$("$BEST" -e "process.stdout.write(require('fs').realpathSync(process.execPath))" 2>/dev/null)
  [ -n "$REAL" ] && [ -x "$REAL" ] && BEST=$REAL;;
esac
echo "ON_PATH=${ON_PATH:-no}"
if [ -n "$BEST" ]; then
  echo "FOUND=$BEST"
  echo "VERSION=$BEST_VERSION"
  echo "OK=yes"
else
  echo "FOUND=none"
  echo "OK=no"
fi

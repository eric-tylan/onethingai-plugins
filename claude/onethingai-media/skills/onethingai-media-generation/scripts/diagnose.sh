#!/bin/sh
# Why does the OneThingAI MCP server not start in Claude? macOS / Linux. Read-only: changes nothing,
# never prints the API key. Searches every usual place unless a folder is given:
#   sh diagnose.sh                 this plugin + all usual places
#   sh diagnose.sh /some/folder    search only there for plugin copies and Claude MCP logs
HERE=$(cd "$(dirname "$0")" && pwd)
PLUGIN_ROOT=$(cd "$HERE/../../.." && pwd)
ROOT=$1

echo "=== Node"
sh "$HERE/find-node.sh"
NODE=$(sh "$HERE/find-node.sh" | sed -n 's/^FOUND=//p')
[ "$NODE" = none ] && NODE=''
echo "ONETHINGAI_NODE=${ONETHINGAI_NODE:-(not set)}"

echo; echo "=== Config"
CONFIG_DIR=${ONETHINGAI_CONFIG_DIR:-$HOME/.config/onethingai-plugin}
if [ -f "$CONFIG_DIR/config.json" ]; then echo "config.json: $CONFIG_DIR/config.json (exists)"; else echo "config.json: $CONFIG_DIR/config.json (missing: the server still starts; tools will ask for setup)"; fi
ls -t "$CONFIG_DIR/logs" 2>/dev/null | head -n 3 | sed 's/^/  recent log: /'

echo; echo "=== This plugin"
echo "PLUGIN_ROOT=$PLUGIN_ROOT"
SERVER="$PLUGIN_ROOT/dist/server.cjs"
if [ -f "$SERVER" ]; then echo "server.cjs: present"; else echo "server.cjs: MISSING (plugin files incomplete; reinstall the plugin)"; fi
if [ -n "$NODE" ] && [ -f "$SERVER" ]; then
  echo "--- with $NODE start once (expect one line {\"result\":{\"protocolVersion\"...})"
  OUT=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"diagnose","version":"1"}}}' | "$NODE" "$SERVER" 2>&1)
  STATUS=$?
  printf '%s\n' "$OUT" | head -c 600; echo; echo "exit=$STATUS"
fi

if [ -n "$ROOT" ]; then PLACES=$ROOT; else
  PLACES="$HOME/.claude
${CLAUDE_CONFIG_DIR:-}
$HOME/Library/Application Support/Claude
$HOME/Library/Caches/claude-cli-nodejs
$HOME/.cache/claude-cli-nodejs
$HOME/.config/Claude"
fi
OLD_IFS=$IFS
IFS='
'
echo; echo "=== Other installed copies of this plugin (newest first)"
for place in $PLACES; do [ -d "$place" ] && find "$place" -path '*onethingai*' -name server.cjs -type f 2>/dev/null; done | while read -r f; do echo "$(date -r "$f" '+%Y-%m-%d %H:%M' 2>/dev/null) $f"; done | sort -r | head -n 10

echo; echo "=== Claude MCP launch log (newest file, last 30 lines)"
LATEST=''
for place in $PLACES; do [ -d "$place" ] && find "$place" -type d -name 'mcp-logs-*onething*' 2>/dev/null; done > "${TMPDIR:-/tmp}/onethingai-diag.$$"
while read -r dir; do
  for f in "$dir"/*; do [ -f "$f" ] && { [ -z "$LATEST" ] || [ "$f" -nt "$LATEST" ]; } && LATEST=$f; done
done < "${TMPDIR:-/tmp}/onethingai-diag.$$"
rm -f "${TMPDIR:-/tmp}/onethingai-diag.$$"
IFS=$OLD_IFS
if [ -n "$LATEST" ]; then echo "$LATEST"; tail -n 30 "$LATEST" | cut -c1-400; else echo "(none found)"; fi

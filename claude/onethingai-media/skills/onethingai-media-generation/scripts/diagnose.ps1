# Why does the OneThingAI MCP server not start in Claude? Windows. Read-only: changes nothing,
# never prints the API key. Searches every usual place unless a folder is given:
#   powershell -NoProfile -ExecutionPolicy Bypass -File diagnose.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File diagnose.ps1 -Root "D:\some\folder"   (search only there)
param([string]$Root)
$ErrorActionPreference = 'SilentlyContinue'
$here = $PSScriptRoot
$pluginRoot = (Resolve-Path (Join-Path $here '..\..\..')).Path

'=== Node'
$finder = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'find-node.ps1')
$finder
$node = ($finder | Where-Object { $_ -like 'FOUND=*' } | Select-Object -First 1) -replace '^FOUND=', ''
if ($node -eq 'none') { $node = $null }
"ONETHINGAI_NODE=$(if ($env:ONETHINGAI_NODE) { $env:ONETHINGAI_NODE } else { '(not set)' })"

''; '=== Config'
$configDir = if ($env:ONETHINGAI_CONFIG_DIR) { $env:ONETHINGAI_CONFIG_DIR } else { Join-Path $env:USERPROFILE '.config\onethingai-plugin' }
$configFile = Join-Path $configDir 'config.json'
if (Test-Path -LiteralPath $configFile) { "config.json: $configFile (exists)" } else { "config.json: $configFile (missing: the server still starts; tools will ask for setup)" }
Get-ChildItem (Join-Path $configDir 'logs') -File | Sort-Object LastWriteTime -Descending | Select-Object -First 3 | ForEach-Object { "  recent log: $($_.Name)" }

''; '=== This plugin'
"PLUGIN_ROOT=$pluginRoot"
$server = Join-Path $pluginRoot 'dist\server.cjs'
if (Test-Path -LiteralPath $server) { 'server.cjs: present' } else { 'server.cjs: MISSING (plugin files incomplete; reinstall the plugin)' }
if ($node -and (Test-Path -LiteralPath $server)) {
  "--- with $node start once (expect one line {`"result`":{`"protocolVersion`"...})"
  $init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"diagnose","version":"1"}}}'
  $out = $init | & $node $server 2>&1 | Out-String
  if ($out.Length -gt 600) { $out = $out.Substring(0, 600) }
  $out.TrimEnd()
  "exit=$LASTEXITCODE"
}

$places = if ($Root) { @($Root) } else {
  @("$env:USERPROFILE\.claude", $env:CLAUDE_CONFIG_DIR, "$env:APPDATA\Claude", "$env:LOCALAPPDATA\AnthropicClaude",
    "$env:LOCALAPPDATA\Claude", "$env:LOCALAPPDATA\claude-cli-nodejs", "$env:APPDATA\claude-cli-nodejs")
}
$places = $places | Where-Object { $_ -and (Test-Path -LiteralPath $_) }

''; '=== Other installed copies of this plugin (newest first)'
$places | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File -Filter server.cjs } | Where-Object { $_.FullName -like '*onethingai*' } |
  Sort-Object LastWriteTime -Descending | Select-Object -First 10 | ForEach-Object { "$($_.LastWriteTime.ToString('yyyy-MM-dd HH:mm')) $($_.FullName)" }

''; '=== Claude MCP launch log (newest file, last 30 lines)'
$latest = $places | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -Directory -Filter 'mcp-logs-*onething*' } |
  ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -File } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($latest) { $latest.FullName; Get-Content -LiteralPath $latest.FullName -Tail 30 | ForEach-Object { if ($_.Length -gt 400) { $_.Substring(0, 400) } else { $_ } } } else { '(none found)' }

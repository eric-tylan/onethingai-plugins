
## Claude：工具不可用时（找不到 Node.js）

本插件的工具由 Node.js 20+ 运行。若本会话中没有 `onethingai_image`、`onethingai_get_settings` 等 onethingai 工具（或 MCP 状态里 onethingai 启动失败），多半是 Claude 找不到 Node.js。按下面做，不要改用其他出图工具，也不要自己下载或安装 Node.js：

1. 运行本技能目录下的查找脚本（只读，不改动任何东西）：
   - macOS / Linux：`sh "<技能目录>/scripts/find-node.sh"`
   - Windows：`powershell -NoProfile -ExecutionPolicy Bypass -File "<技能目录>/scripts/find-node.ps1"`
2. 按输出处理：
   - `OK=no`：电脑上没有可用的 Node.js 20+。请用户二选一：从 https://nodejs.org 安装 LTS 版本，装好后完全退出并重新打开 Claude；或者告诉你 node 的完整路径，再按下一条设置。`CANDIDATE` 里只有低于 v20 的版本时，请用户升级。
   - `OK=yes` 但 `ON_PATH=no`（电脑上有 Node，但 Claude 的 PATH 里没有）：告诉用户找到的路径，征得同意后在 `~/.claude/settings.json` 的 `env` 中加入 `"ONETHINGAI_NODE": "<FOUND 的路径>"`（只加这一项，保留文件中其他内容；Windows 路径用正斜杠，如 `C:/Program Files/nodejs/node.exe`），然后请用户完全退出并重新打开 Claude。仍不生效时，请用户把 ONETHINGAI_NODE 设为系统环境变量（Windows：`setx ONETHINGAI_NODE "C:/Program Files/nodejs/node.exe"`），再重新打开 Claude。
   - `OK=yes` 且 `ON_PATH` 有路径：Node 正常，问题在别处。请用户重新打开 Claude 再试；仍失败时如实说明，不要猜测原因。
3. 用户也可以随时手动指定 Node：设置 `ONETHINGAI_NODE` 为 node 的完整路径（同上），插件就会用它启动。

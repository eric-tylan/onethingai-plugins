# 在 WorkBuddy（CodeBuddy）中使用

仓库里的 `workbuddy/onethingai-media` 是按 WorkBuddy 插件标准准备好的插件目录：

```
workbuddy/onethingai-media/
├─ .workbuddy-plugin/plugin.json   插件清单
├─ mcp.json                        连接器（本插件的 MCP 服务，超时 300 秒）
├─ skills/onethingai-media-generation/SKILL.md
├─ ai.workbuddy/assets/icon.svg
└─ dist/server.cjs                 构建好的插件服务
```

安装后，WorkBuddy 可以使用全部功能：生成和编辑图片、生成视频、首次设置和修改设置。配置文件、API Key 和所有设置与 Codex、dsh 共用（`~/.config/onethingai-plugin/config.json`），已经在其他应用里设置过的电脑不用再设置。

需要电脑上安装 [Node.js](https://nodejs.org/) 20 或更高版本。

## WorkBuddy 桌面版：注册到本地插件市场

WorkBuddy 桌面版通过本机的本地插件市场安装自己的插件，不能在对话框里用 `/plugin marketplace add`。

### 让 WorkBuddy 助手帮你装（最省事）

把下面这段话发给 WorkBuddy 的助手：

```
请帮我安装一个 WorkBuddy 插件：仓库 https://github.com/eric-tylan/onethingai-plugins （私有仓库，用我电脑上的 git 凭据克隆），
插件目录是仓库里的 workbuddy/onethingai-media，已经是 WorkBuddy 插件标准结构。
请把这个目录复制到本地插件市场 workbuddy-plugins-local（插件名 onethingai-media），校验后用注册脚本注册，不要手动改 marketplace.json。完成后告诉我在哪里启用。
```

### 自己装

1. 把仓库克隆到电脑上：`git clone https://github.com/eric-tylan/onethingai-plugins.git`
2. 把 `onethingai-plugins/workbuddy/onethingai-media` 整个文件夹复制到：
   - Windows：`%USERPROFILE%\.workbuddy\plugins\marketplaces\workbuddy-plugins-local\onethingai-media\`
   - Mac：`~/.workbuddy/plugins/marketplaces/workbuddy-plugins-local/onethingai-media/`
3. 运行 WorkBuddy 的插件校验脚本和注册脚本，把插件登记到本地市场（不要手动修改本地市场的 `marketplace.json`）。不清楚脚本在哪里时，可以让 WorkBuddy 助手代为运行。
4. 回到 WorkBuddy 左下角的 **+** 菜单，在插件列表中启用 **onethingai-media**。

安装后新建对话，说 **设置 OneThingAI**，按提示把 API Key 粘贴进打开的配置文件。之后的用法和 Codex 一样，见仓库首页的 README。

### 更新

在仓库文件夹里 `git pull`，用新的 `workbuddy/onethingai-media` 替换本地市场里的同名文件夹，再运行注册脚本（或让助手代办）。配置文件和 API Key 不受影响。

## CodeBuddy 命令行（CLI）

CodeBuddy 命令行支持从 GitHub 添加插件市场：

```
/plugin marketplace add eric-tylan/onethingai-plugins
/plugin install onethingai-media@personal-onethingai
```

仓库是私有的，需要电脑上的 git 能访问它；也可以用 `git@github.com:eric-tylan/onethingai-plugins.git`。

## 已知差异

- **视频等待**：连接器的超时设为 300 秒，插件在一次调用中最多等视频 4 分钟。如果等待仍被中断，任务不会丢失，说"继续查询视频"即可；也可以在配置文件中把 `videoWaitSeconds` 改小。
- **图片和视频的显示**：插件会把图片保存为文件，并让模型在回复里放 `![](file:///…)` 链接。WorkBuddy 是否在对话中显示这种本机图片取决于 WorkBuddy 本身；如果不显示，图片仍在保存文件夹中。
- 工具名可能带有前缀（例如 `mcp__onethingai__onethingai_image`），与 Codex 中是同一个工具。

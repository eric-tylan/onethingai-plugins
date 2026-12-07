# 在 WorkBuddy（CodeBuddy）中使用

本仓库同时是一个 WorkBuddy / CodeBuddy 插件市场。安装后，WorkBuddy 可以使用全部功能：生成和编辑图片、生成视频、首次设置和修改设置。

- 配置文件、API Key 和所有设置与 Codex、dsh 共用（`~/.config/onethingai-plugin/config.json`）。已经在其他应用里设置过的电脑不用再设置。
- 需要电脑上安装 [Node.js](https://nodejs.org/) 20 或更高版本。
- 安装第三方插件可能需要 WorkBuddy 的相应版本或权限（部分版本的插件、MCP 功能仅在企业版提供）。

## 安装

### 在插件页面安装（推荐）

1. 打开 WorkBuddy 客户端，进入 **插件** 页面，点击 **+**（有的版本是"插件市场 → 添加市场"）。
2. 填入 `https://github.com/eric-tylan/onethingai-plugins.git`，确认。仓库是私有的：客户端会用这台电脑上 git 的凭据克隆它；如果失败，改填 `git@github.com:eric-tylan/onethingai-plugins.git`（需要配置过 GitHub SSH 密钥）。
3. 在添加的市场里找到 **OneThingAI 多媒体生成**，点击 **安装**。
4. 新建对话，说 **设置 OneThingAI**。

有的版本添加市场后不会在面板里单独列出这个市场；找不到插件时，用下面的命令安装。

### 用命令安装

在 WorkBuddy 的对话框里输入下面的命令，添加插件市场（仓库是私有的，电脑上需要能用 git 访问它；配置过 GitHub SSH 密钥时用第二种写法）：

```
/plugin marketplace add eric-tylan/onethingai-plugins
```

或

```
/plugin marketplace add git@github.com:eric-tylan/onethingai-plugins.git
```

然后安装插件：

```
/plugin install onethingai-image-generation@personal-onethingai
```

也可以在 `/plugin` 打开的插件界面里找到 **OneThingAI 多媒体生成** 安装。

安装后新建对话，说 **@OneThingAI 多媒体生成 设置 OneThingAI**（或直接说"设置 OneThingAI"），按提示把 API Key 粘贴进打开的配置文件。之后的用法和 Codex 一样，见仓库首页的 README。

## 更新

在插件界面中更新插件市场，或运行：

```
/plugin marketplace update personal-onethingai
```

然后重新打开 WorkBuddy、新建对话。配置文件和 API Key 不受影响。

## 已知差异

- **生成视频的等待时间**：插件在一次工具调用中最多等视频 4 分钟（`videoWaitSeconds`，默认 240 秒）。如果 WorkBuddy 对工具调用的超时更短，等待可能被中断；任务本身不会丢失，说"继续查询视频"即可。也可以在配置文件中把 `videoWaitSeconds` 改小（例如 50），让插件更早返回任务 ID。
- **图片和视频的显示**：插件会把图片保存为文件，并让模型在回复里放 `![](file:///…)` 链接。WorkBuddy 是否在对话中显示这种本机图片取决于 WorkBuddy 本身；如果不显示，图片仍在保存文件夹中，也可以点击链接打开。
- 工具名可能带有前缀（例如 `mcp__onethingai__onethingai_image`），与 Codex 中是同一个工具。

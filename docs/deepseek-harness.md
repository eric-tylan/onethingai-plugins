# 在 DeepSeek Harness（dsh）中使用

本插件的核心是一个标准的 MCP 服务，dsh 通过自带的 MCP 客户端就能使用全部功能：生成和编辑图片、生成视频、首次设置和修改设置。不需要重新生成插件。

和 Codex 的区别：

- dsh 不能安装 Codex 插件包，需要手动添加 MCP 服务器，并放入技能文件。
- 配置文件、API Key 和所有设置与 Codex 共用（`~/.config/onethingai-plugin/config.json`）。已经在 Codex 里设置过的电脑不用再设置。
- 在 dsh 里，工具名带有前缀，例如 `mcp__onethingai__onethingai_image`。

## 准备

1. 安装 [Node.js](https://nodejs.org/) 20 或更高版本。
2. 把仓库克隆到电脑上（仓库是私有的，需要能访问它的 GitHub 账号）：

   ```sh
   git clone https://github.com/eric-tylan/onethingai-plugins.git
   ```

   记下插件服务文件的完整路径，下面会用到：

   - Mac / Linux：`/Users/你的用户名/onethingai-plugins/plugins/onethingai-image-generation/dist/server.cjs`
   - Windows：`C:/Users/你的用户名/onethingai-plugins/plugins/onethingai-image-generation/dist/server.cjs`（用正斜杠 `/` 即可）

   在仓库文件夹里运行 `pwd`（Mac / Linux）或 `cd`（Windows）可以看到完整路径。

## 第一步：添加 MCP 服务器

打开 dsh 的配置文件 `cordis.patch.yml`：在 dsh 设置页顶部点击 **打开配置文件** 最方便；也可以直接打开 `~/.dsh/profiles/web/cordis.patch.yml`（用 `dsh web` 启动时 profile 为 `web`；设置过 `DSH_HOME` 时在该目录下）。在文件末尾加入下面这段（文件里已有的内容保持不变）：

```yaml
- insert:
    - id: mcp-onethingai
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: onethingai
        transport: stdio
        command: node
        args: ['/完整路径/onethingai-plugins/plugins/onethingai-image-generation/dist/server.cjs']
        # dsh 默认每次工具调用 60 秒超时；生成视频时插件最多会等 4 分钟，所以调到 300 秒。
        toolCallTimeoutMs: 300000
```

保存后重启 dsh。也可以在 dsh Web / Desktop 的 **Settings** 里添加 MCP 服务器，命令填 `node`，参数填上面的完整路径；但那里如果不能设置超时，生成视频时可能会在 60 秒后被中断，建议用上面的配置文件方式。

`serverName` 请保持为 `onethingai`。

## 第二步：放入技能

技能告诉模型如何首次设置、如何显示图片、视频任务不要重复创建等规则。把技能文件夹放到 dsh 的技能目录 `~/.dsh/skills/` 下：

Mac / Linux（用链接，之后 `git pull` 更新仓库时技能自动跟着更新）：

```sh
mkdir -p ~/.dsh/skills
ln -s "$(pwd)/onethingai-plugins/plugins/onethingai-image-generation/skills/onethingai-media-generation" ~/.dsh/skills/onethingai-media-generation
```

Windows（PowerShell，复制文件夹；更新仓库后需要重新复制）：

```powershell
New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
Copy-Item -Recurse -Force ".\onethingai-plugins\plugins\onethingai-image-generation\skills\onethingai-media-generation" "$HOME\.dsh\skills\"
```

## 第三步：开始使用

新建对话，说 **设置 OneThingAI**，按提示把 API Key 粘贴进打开的配置文件。之后的用法和 Codex 一样，见仓库首页的 README。

## 更新

在仓库文件夹里运行 `git pull`，然后重启 dsh。Windows 上记得重新复制技能文件夹。

## 已知差异

- **图片和视频的显示**：插件会把图片保存为文件，并让模型在回复里放 `![](file:///…)` 链接。dsh 的界面是否显示这种本机图片取决于 dsh 本身；如果不显示，图片仍在保存文件夹中，也可以点击链接打开。
- **环境变量**：dsh 不会把名字里带 KEY、TOKEN 等字样的环境变量传给 MCP 服务，所以请把 API Key 放在配置文件里（这也是插件的默认方式）。
- dsh 目前是开发者预览版，配置写法可能随版本变化；如果上面的配置不生效，请参考 dsh 官方仓库中 `packages/mcp/mcp-client` 的说明。

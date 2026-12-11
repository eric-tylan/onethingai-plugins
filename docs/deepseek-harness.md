# 在 DeepSeek Harness（dsh）中使用

本仓库同时是一个 dsh 插件。安装后，dsh 可以使用全部功能：生成和编辑图片、生成视频、首次设置和修改设置。

- 配置文件、API Key 和所有设置与 Codex 共用（`~/.config/onethingai-plugin/config.json`）。已经在 Codex 里设置过的电脑不用再设置。
- 插件服务用 dsh 自己的运行环境启动，一般不需要另外安装 Node.js。
- 在 dsh 里，工具名带有前缀，例如 `mcp__onethingai__onethingai_image`。

## 安装（推荐）

打开 dsh 的 **添加插件**，在输入框里填下面任意一种，点击 **安装**：

| 填写 | 适用情况 |
| --- | --- |
| `git+ssh://git@github.com/eric-tylan/onethingai-plugins.git` | 电脑上配置过 GitHub SSH 密钥（仓库是私有的，推荐） |
| `github:eric-tylan/onethingai-plugins` | 电脑上的 git 能用账号访问这个私有仓库 |
| 本机文件夹路径，例如 `/Users/你的用户名/onethingai-plugins` | 已经用 `git clone` 下载了仓库 |

安装后，新建对话，说 **@OneThingAI 多媒体生成 设置 OneThingAI**（或直接说"设置 OneThingAI"），按提示把 API Key 粘贴进打开的配置文件。之后的用法和 Codex 一样，见仓库首页的 README。

插件已经包含构建好的文件，不需要授权构建步骤。

## 更新

dsh 对非官方插件不提供"更新"按钮：先在插件页卸载 OneThingAI，再按上面的方式重新安装。配置文件和 API Key 不受影响。

如果是用本机文件夹路径安装的，先在该文件夹里运行 `git pull`，再重新安装。

## 备用方法：手动配置

如果插件安装不成功，也可以手动接入：

1. 把仓库克隆到电脑上，并安装 [Node.js](https://nodejs.org/) 20 或更高版本：

   ```sh
   git clone https://github.com/eric-tylan/onethingai-plugins.git
   ```

2. 在 dsh 设置页顶部点击 **打开配置文件**（`cordis.patch.yml`，一般为 `~/.dsh/profiles/web/cordis.patch.yml`），在文件末尾加入（已有内容保持不变）：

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

   Windows 路径用正斜杠，例如 `C:/Users/你的用户名/onethingai-plugins/...`。

3. 把技能放到 `~/.dsh/skills/`：

   Mac / Linux：

   ```sh
   mkdir -p ~/.dsh/skills
   ln -s "$(pwd)/onethingai-plugins/plugins/onethingai-image-generation/skills/onethingai-media-generation" ~/.dsh/skills/onethingai-media-generation
   ```

   Windows（PowerShell）：

   ```powershell
   New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
   Copy-Item -Recurse -Force ".\onethingai-plugins\plugins\onethingai-image-generation\skills\onethingai-media-generation" "$HOME\.dsh\skills\"
   ```

4. 重启 dsh。

不要同时使用插件和手动配置：两者都使用服务器名 `onethingai`，会冲突。

## 已知差异

- **图片和视频的显示**：插件会把图片保存为文件，并让模型在回复里用普通本机路径（如 `C:/Users/…/xxx.png`）显示图片，dsh 能直接显示（`file://` 链接 dsh 显示不了）。超过 1 MB 的图显示缩小图，下面附“打开原图所在文件夹”的链接；回复最后会写出原图在电脑上的绝对路径。
- **环境变量**：dsh 不会把名字里带 KEY、TOKEN 等字样的环境变量传给插件服务，所以请把 API Key 放在配置文件里（这也是插件的默认方式）。
- dsh 目前是开发者预览版，插件和配置的写法可能随版本变化。

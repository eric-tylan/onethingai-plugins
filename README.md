# OneThingAI 多媒体生成插件

**当前版本：0.9.16**

用一句话通过 OneThingAI 生成图片、修改图片、生成视频。支持 Codex、ChatGPT 桌面应用（Work 模式）、Claude、DeepSeek Harness（dsh）和 WorkBuddy。插件在你自己的电脑上运行，同一台电脑上的各个应用共用同一份配置和 API Key。

## 支持的模型

**图片**

| 模型 | 能做什么 |
| --- | --- |
| **OIM25FE**（默认）、OIM25SBT、OIM2 | 文字生成图片；修改图片（可多张） |
| **GIM3P**（1K）、GIM3P4K（4K） | 文字生成；修改；多图融合 |
| **GIM31F**（1K）、GIM31F2K、GIM31F4K | 同上，更快更便宜 |
| **Seedream 5.5** | 文字生成；参考图（最多 10 张）；透明背景；拆图层；识别文字 |

**视频**

| 模型 | 清晰度 | 时长 | 特点 |
| --- | --- | --- | --- |
| **Seedance 2.0 Fast**（默认） | 480p、720p | 4–15 秒 | 速度快，可生成声音 |
| Seedance 2.0 | 480p–1080p | 4–15 秒 | 支持 1080p，更听指令 |
| Seedance 2.0 Mini | 480p、720p | 4–15 秒 | 轻量版 |
| Seedance 2.5 | 480p–1080p | 4–30 秒 | 可先做样片；可编辑、延长视频 |
| MiniMax-H3 | 768P、2K | 4–15 秒 | 支持图片/视频/音频素材 |
| 通义万相 Wan 3.0 | 480P–1080P | 2–30 秒 | 视频编辑和延长；任务不能取消 |

Seedance 系列都支持文字、首尾帧、参考图片/视频/音频生成视频。

## 安装

先装好 [Node.js](https://nodejs.org/) 20 或以上（WorkBuddy 除外，它会用自带的）。

**Codex**：插件设置 → 添加插件市场，填 `eric-tylan/onethingai-plugins`，在 **Personal OneThingAI** 里安装 **OneThingAI 多媒体生成**，然后完全退出 Codex 再打开。终端方式：

```sh
codex plugin marketplace add eric-tylan/onethingai-plugins --ref main
codex plugin add onethingai-image-generation@personal-onethingai
```

**ChatGPT 桌面应用**：和 Codex 用同一个插件。先用上面的终端命令添加插件市场（`codex plugin marketplace add ...`），然后完全退出 ChatGPT 再打开，在 **插件** 里选择 **Personal OneThingAI**，安装 **OneThingAI 多媒体生成**。

使用时要**切到 Work 模式，在本机运行的对话里**用：在输入框输入 `@`，选 **OneThingAI 多媒体生成**，再说要做什么。

> 插件需要在你的电脑上运行（本机 MCP 服务器），ChatGPT 的 **Chat 模式、网页版、手机版和云端 Work 对话都在云端运行，用不了本插件**，在那里 @ 插件也找不到它的技能和工具。这是 ChatGPT 的限制，插件本身改不了。

**Claude**（桌面应用或 Claude Code）：添加插件市场 `eric-tylan/onethingai-plugins`，安装 **onethingai-media**。Claude Code 里运行：

```
/plugin marketplace add eric-tylan/onethingai-plugins
/plugin install onethingai-media@personal-onethingai
```

**DeepSeek Harness**：在 **添加插件** 里填 `git+ssh://git@github.com/eric-tylan/onethingai-plugins.git`，详见 [docs/deepseek-harness.md](docs/deepseek-harness.md)。

**WorkBuddy**：见单独的仓库 [onethingai-workbuddy](https://github.com/eric-tylan/onethingai-workbuddy)。

**OpenCode**（命令行和桌面应用）：在终端运行下面一条命令，然后完全退出 OpenCode 再打开。详见单独的仓库 [onethingai-opencode](https://github.com/eric-tylan/onethingai-opencode)。

```sh
npx -y github:eric-tylan/onethingai-opencode
```

## 第一次使用：设置 API Key

1. 新建对话，说 **设置 OneThingAI**（Codex 里写 **@OneThingAI 多媒体生成 设置 OneThingAI**）。
2. 插件会创建配置文件并用文本编辑器打开。
3. 把 API Key 粘贴到 `"apiKey": ""` 的引号中间，保存。
4. 回到对话回复"好了"。

API Key 在 OneThingAI 控制台的密钥管理页面获取。**不要把 API Key 发到聊天里**；万一发了，请到控制台换一个新的。

## 日常使用

先选中插件，再用平常的话说要做什么。选中插件能保证这次一定由 OneThingAI 来做：

- **Codex、ChatGPT 桌面应用**：在输入框输入 `@`，选 **OneThingAI 多媒体生成**
- **Claude**（桌面应用或 Claude Code）：在输入框输入 `/`，选 **onethingai-media**
- **OpenCode**：直接说要做什么，带上“用 OneThingAI”更稳
- 其他应用：按它选中插件的方式选中 OneThingAI

例如（先输入 `@` 或 `/` 选中插件，再接着写）：

- 画一只在月光下跳舞的小猫，水彩风格
- （附上图片）在右下角加上浅灰色的 "AI GENERATED" 水印
- 用 Gemini 3 Pro Image 4K（GIM3P4K）把这三张图融合成一张
- 用豆包 Seedream 5.5 生成一个透明背景的咖啡杯图标
- 用豆包 Seedance 生成一段 5 秒的视频，一只戴墨镜的猫在天台上跳舞
- （附上图片）用豆包 Seedance 把这张图做成视频，海浪慢慢拍打岩石

不说模型时用默认模型。插件支持的模型见上面的表格；实际可用以 OneThingAI 控制台的【模型广场】为准。

没有选中插件时，画图、改图、做视频一般也会用本插件（`preferForAllImages` 默认开启），但不如选中插件可靠。想改回用软件自带的出图，就把它改成 `false`。

视频可以说明清晰度、时长、画面比例（16:9、9:16、1:1 等）、是否要声音、是否加水印。

**关于视频**
- 通常要几分钟。插件最多等约 6 分钟，完成后给出本机播放链接和"下载视频"链接。
- 没等到的话，稍后说"继续查询"即可，不会重新生成，也不会重复收费。
- 还在排队的任务可以取消，已经开始生成的不能取消。
- 本机视频、音频素材最大 50 MB，更大的请用网络链接。

> 每次生成都会消耗 OneThingAI 的 API 额度，视频比图片贵。

## 显示与保存

图片直接显示在对话里，视频以链接给出。默认只临时存放：超过 24 小时的文件，会在下次生成或应用重新连上插件时自动删除（只删插件自己生成的文件）。要长期保留，就打开**永久保存**（`saveToFolder`）。

| 系统 | 永久保存 | 临时存放 |
| --- | --- | --- |
| Mac | `~/Pictures/OneThingAI` | `~/Library/Caches/OneThingAI/temp` |
| Windows | `C:\Users\你的用户名\Pictures\OneThingAI` | `C:\Users\你的用户名\AppData\Local\OneThingAI\Temp` |
| Linux | `~/Pictures/OneThingAI` | `~/.cache/onethingai/temp` |

两个位置都可以改。文件夹路径最好只用英文、不带空格，否则图片可能显示不出来。

## 修改设置

直接在对话里说，例如"把默认模型改成 GIM3P4K""永久保存我生成的图片""开启开发者模式"。在 Codex 和 ChatGPT（Work 模式）里请在前面加上 **@OneThingAI 多媒体生成**。

也可以说**我想配置设置**，插件会打开配置文件。改完保存即可，不用重启。

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| `defaultModel` | `OIM25FE` | 默认图片模型 |
| `enabledModels` | 全部 | 允许使用的图片模型 |
| `defaultVideoModel` | Seedance 2.0 Fast | 默认视频模型 |
| `enabledVideoModels` | 全部 | 允许使用的视频模型，`[]` 表示关闭视频 |
| `videoWaitSeconds` | `360` | 视频最多等待的秒数（0–360）。等不到也没关系，稍后可以继续查询 |
| `requestTimeoutSeconds` | `360` | 每次请求最多等待的秒数（5–600）。图片是一次性返回的，超时就拿不回来，生成 4K 等大图时可以再调大 |
| `showImages` | `true` | 在对话中显示图片 |
| `imagesToAI` | `false` | 是否把图片也发给 AI 看（小于 3.5 MB；模型需支持看图）。默认只给图片地址，省 token、不会因结果过大出错。Claude 系列软件始终发送 |
| `saveToFolder` | `false` | 永久保存图片和视频 |
| `saveFolder` / `tempFolder` | 见上表 | 永久保存 / 临时存放的文件夹 |
| `preferForAllImages` | `true` | 所有图片和视频请求都只用本插件 |
| `developerMode` | `false` | 开发者模式 |

配置文件在 `~/.config/onethingai-plugin/config.json`（Windows：`C:\Users\你的用户名\.config\onethingai-plugin\config.json`）。文件开头的 `_说明` 里写了每一项的含义。

**开发者模式**：开启后，每次调用都会在回复末尾显示完整的请求和响应（地址、头、内容、耗时），同时保存到配置文件夹下的 `logs`，日志保留 7 天后自动删除。API Key 会被隐藏，图片数据会被省略。排查问题时再开。

不开开发者模式时，对话里只带一行简短的上游摘要（HTTP 状态、上游状态或原因、请求 ID）；完整的请求与响应仍会存到 `logs` 下的 `calllog-*.txt`（保留 24 小时，同样隐藏密钥、省略图片数据），并告诉 AI 文件位置：结果不对或出错时，AI 会先读这个文件自行纠正。

## 更新

- **Codex**：插件设置里找到 **Personal OneThingAI**，点 **Upgrade**，然后重启 Codex。
- **Claude**：在插件市场里更新。
- **dsh**：重新安装。
- **WorkBuddy**：见 [onethingai-workbuddy](https://github.com/eric-tylan/onethingai-workbuddy)。
- **OpenCode**：重新运行安装命令 `npx -y github:eric-tylan/onethingai-opencode`。

更新不会影响配置文件和 API Key。

## 常见问题

**没有反应或提示没有工具**：完全退出应用再打开，新建对话；再确认装了 Node.js 20 以上。

**ChatGPT 里 @ 了插件却找不到技能和工具**：确认是在桌面应用的 **Work 模式、本机运行**的对话里。Chat 模式、网页版和云端对话用不了本插件。

**画图时没用 OneThingAI**：确认 `preferForAllImages` 为 `true`（0.9.5 之前生成的配置文件里是 `false`，要手动改），并重新上传技能；仍不行就在话里提到 OneThingAI。

**图片没显示**：确认 `showImages` 为 `true`，保存路径只用英文、不带空格。

**提示配置文件格式有误**：通常是少了英文引号或逗号，按提示的行号检查。

**提示 API Key 有误**：确认只粘贴了密钥本身，前后没有空格或换行。

## 版本记录

| 版本 | 更新内容 |
| --- | --- |
| 0.9.16 | 新增 OpenCode（命令行和桌面应用）：单独的仓库 [onethingai-opencode](https://github.com/eric-tylan/onethingai-opencode)，一条命令 `npx -y github:eric-tylan/onethingai-opencode` 安装或更新（自动识别 OpenCode 1 / 2 的配置格式，保留配置文件里原有的内容和注释）。插件在 OpenCode 里给出普通文件路径，不用 file:// 链接。其他应用没有变化 |
| 0.9.15 | 请求超时 `requestTimeoutSeconds` 默认从 120 秒改为 360 秒（4K 等大图常常 120 秒内传不完；图片是一次性返回的，超时就拿不回来）；视频等待 `videoWaitSeconds` 默认从 240 秒改为 360 秒，上限从 280 改为 360。配置文件里还是旧默认值（120 / 240）的自动改成 360，自己改过的不动。Claude、WorkBuddy 和 DeepSeek Harness 的单次工具调用上限从 5 分钟改为 15 分钟 |
| 0.9.14 | README：使用时先输入 `@`（Codex、ChatGPT）或 `/`（Claude）选中插件，再说要做什么；例子里的模型用全名。显示给用户的模型列表（“可选模型”等）用全名加代号，如 GPT Image 2.5 Flare（OIM25FE）：设置信息里新增 `modelNames`，DeepSeek Harness 设置页的模型选项和配置错误提示也用全名；请求和配置文件仍用代号 |
| 0.9.13 | 所有工具：回复用用户的语言；提到模型用全名加代号（如 GPT Image 2.5 Flare（OIM25FE））；说“插件支持某模型”而不是“你可以用”，并加上“实际可用以 OneThingAI 控制台的【模型广场】为准。”Claude：插件连不上时分两步设置 Node.js——先写进 `~/.claude/settings.json` 的 `env`，重新打开后仍不行再设为系统环境变量（Windows `setx`，macOS `launchctl setenv`）；找 Node 时不再用 fnm 的临时路径（`fnm_multishells`，终端关掉就失效），改用真正的安装路径 |
| 0.9.12 | Claude：插件工具无法启动时，Claude 运行自带的诊断脚本（Mac/Linux 用 diagnose.sh，Windows 用 diagnose.ps1），检查 Node.js、配置文件（`ONETHINGAI_CONFIG_DIR` 或 `~/.config/onethingai-plugin`）、试启动服务器、列出所有已安装的插件副本和 Claude 最新的 MCP 启动日志；默认搜索所有常见位置，用户指定文件夹时只搜索那里（只读，不显示密钥）。Codex、DeepSeek Harness 只有版本号变化 |
| 0.9.11 | 出图结果下载到一半连接中断时，日志保留 HTTP 状态、x-request-id 和中断原因，并提示图片很可能已生成并计费、不要自动重试；网络错误显示真实原因。Claude：停止工具调用会同时取消 OneThingAI 请求；Windows 生成缩小图失败时不再把几 MB 的原图塞进结果，改为给出文件路径；可用 `ONETHINGAI_NODE` 手动指定 node 路径，工具不可用时自动查找 Node.js，找不到就请用户安装或指定路径（Codex、DeepSeek Harness 的配置不变） |
| 0.9.10 | 每次回复的最后都写出文件在电脑上的绝对路径（所有软件，不管是否开启开发者模式）；Claude 里不再放显示不了的本地图片链接，图片在工具结果里显示 |
| 0.9.9 | 出图结果默认只给图片文件地址，不再附带图片数据（省 token，修复 DeepSeek Harness 等软件里大图导致的“MCP connection closed”）；新增 `imagesToAI` 设置，需要 AI 看图时再开启；Claude 系列软件仍附带图片数据（3.5 MB 以内），否则看不到图；视频尾帧同样处理；DeepSeek Harness 改用普通本地路径显示图片（Windows、Mac 都已确认）；超过 1 MB 的图在对话里显示缩小图（长边 1600 像素），下面附“打开原图所在文件夹”的链接 |
| 0.9.8 | WorkBuddy / CodeBuddy 中出图结果不再附带整张图片数据（避免结果过大被丢弃），图片由软件按文件路径显示；不开开发者模式也保存完整请求与响应（24 小时），供 AI 自动纠错 |
| 0.9.7 | 修复 MiniMax-H3 视频做好后一直显示"生成中"；MiniMax-H3 纯文字生成默认 16:9 比例；失败时直接显示上游给出的原因；不开开发者模式也附一行上游摘要；开发者日志保留 7 天；连上插件时清理过期临时文件 |
| 0.9.6 | 支持 ChatGPT 桌面应用（Work 模式本机对话）；WorkBuddy 新对话第一句就能用插件（连接器不再延迟加载）；Mac 版 WorkBuddy 启动脚本 |
| 0.9.5 | 默认所有图片和视频请求都只用 OneThingAI；新配置中 `preferForAllImages` 默认为 `true`；WorkBuddy / CodeBuddy 中图片能直接显示在对话里 |
| 0.9.4 | WorkBuddy 版移到单独仓库 onethingai-workbuddy |
| 0.9.3 | 支持安装到 Claude |
| 0.9.1–0.9.2 | 支持 WorkBuddy / CodeBuddy |
| 0.9.0 | 支持 DeepSeek Harness |
| 0.8.x | 新增 OIM25SBT、OIM2、Gemini 系列图片模型；新增 Seedance 2.0 / 2.0 Mini / 2.5、MiniMax-H3、通义万相 Wan 3.0 视频模型 |
| 0.7.x | 新增视频生成（Seedance 2.0 Fast）；插件改名为"OneThingAI 多媒体生成" |
| 0.6.x | 修改图片时上传图片文件，可多张；Seedream 支持本机图片 |
| 0.5.x | 永久保存 / 临时存放；说"我想配置设置"打开配置文件 |
| 0.4.x | 图片显示在对话中；开发者模式 |
| 0.3.x | 在对话中完成首次设置 |

---

### 给开发者

代码在 `plugins/onethingai-image-generation`，在该目录运行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。发布前提交重新生成的 `dist/server.cjs`，再在仓库根目录运行 `node scripts/sync-plugins.mjs --workbuddy <WorkBuddy 仓库目录>`，同步 Claude 插件目录和 WorkBuddy 仓库（加 `--check` 只检查）。

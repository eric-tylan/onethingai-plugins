# OneThingAI 多媒体生成插件

**当前版本：0.9.4**

在 Codex 桌面应用里，用一句话就能通过 OneThingAI 生成图片、修改图片、生成视频。图片会直接显示在对话中，视频点击链接即可观看。

## 能做什么

**图片模型**

| 模型 | 适合做什么 |
| --- | --- |
| **OIM25FE**（默认）、**OIM25SBT**、**OIM2**（OpenAI 系列） | 根据文字生成图片；修改图片（可一次给多张图） |
| **GIM3P**（1K）、**GIM3P4K**（4K）（Gemini 3 Pro） | 根据文字生成图片；修改图片；把多张图片融合成一张 |
| **GIM31F**（1K）、**GIM31F2K**（2K）、**GIM31F4K**（4K）（Gemini 3.1 Flash，更快更便宜） | 同上 |
| **Seedream 5.5**（豆包） | 根据文字生成图片；参考图生成（最多 10 张）；透明背景；把图片拆成多个图层；识别图片中的文字 |

**视频模型**

| 模型 | 清晰度 | 时长 | 特点 |
| --- | --- | --- | --- |
| **Seedance 2.0 Fast**（默认） | 480p、720p | 4–15 秒 | 速度快；文字、首尾帧、参考图片/视频/音频生成视频，可生成声音 |
| **Seedance 2.0** | 480p–1080p | 4–15 秒 | 同上，支持 1080p，更听指令 |
| **Seedance 2.0 Mini** | 480p、720p | 4–15 秒 | 轻量版，最多参考 9 张图、3 段视频、3 段音频 |
| **Seedance 2.5** | 480p–1080p | 4–30 秒 | 最新版；可先做低成本样片再出正式视频；可编辑、延长视频 |
| **MiniMax-H3** | 768P、2K | 4–15 秒 | 支持图片、视频、音频素材，可加 AIGC 水印 |
| **通义万相 Wan 3.0** | 480P–1080P | 2–30 秒 | 多模态参考、视频编辑和延长；任务不能取消 |

不指定模型时，图片用默认模型 OIM25FE，视频用 Seedance 2.0 Fast，都可以修改。说"用 GIM31F4K 画……""用万相生成视频……"即可指定模型。

## 安装

需要先在电脑上安装 [Node.js](https://nodejs.org/)（20 或更高版本）。

1. 打开 Codex 桌面应用的插件设置，添加插件市场，地址填：
   `git@github.com:eric-tylan/onethingai-plugins.git`
   （或 `eric-tylan/onethingai-plugins`）
2. 在插件市场 **Personal OneThingAI** 中找到 **OneThingAI 多媒体生成**，点击安装。
3. 完全退出 Codex（Mac 按 Cmd+Q），重新打开，并新建一个对话。

习惯用终端的话，也可以运行：

```sh
codex plugin marketplace add eric-tylan/onethingai-plugins --ref main
codex plugin add onethingai-image-generation@personal-onethingai
```

## 第一次使用：设置 API Key

不需要打开终端，在对话里完成：

1. 新建对话，输入：**@OneThingAI 多媒体生成 设置 OneThingAI**
2. 插件会自动创建配置文件，并用记事本（Windows）或 TextEdit（Mac）打开它。
3. 找到这一行：`"apiKey": ""`，把你的 OneThingAI API Key 粘贴到两个英文引号中间，保存文件。
4. 回到对话回复"好了"，插件会检查是否设置成功。

API Key 可以在 OneThingAI 控制台的密钥管理页面获取。

> 请不要把 API Key 直接发到聊天里，只粘贴到配置文件中。如果不小心发到了聊天里，建议到 OneThingAI 控制台更换一个新的密钥。

## 日常使用

用平常的话描述你想要的图片就行，**不需要 @ 插件**。只要在话里提到 OneThingAI，Codex 就会使用本插件。例如：

- **生成图片**：用 OneThingAI 画一只在月光下跳舞的小猫，水彩风格
- **修改图片**（先在对话里附上图片）：用 OneThingAI 在这张图右下角加上 "AI GENERATED" 的浅灰色水印，其他不要改
- **多张图片一起改**：用 OneThingAI 把这两张图里的人物放到同一张海报上
- **指定模型**：用 GIM3P4K 把这三张图融合成一张
- **Seedream 透明背景**：用 Seedream 生成一个透明背景的咖啡杯图标
- **Seedream 图层拆分**：用 Seedream 把这张海报拆成图层，并识别上面的文字

**想连 OneThingAI 都不用说？** 打开"默认使用 OneThingAI"：设置 `preferForAllImages` 为 `true`（例如说"@OneThingAI 多媒体生成 以后图片都默认用 OneThingAI"）。之后所有画图、改图的请求都会默认交给本插件；你明确说用别的工具时除外。

修改图片时，直接在对话里附上图片即可，也可以给图片链接。用插件刚生成的图片也能接着修改。

> 每次生成或修改图片都会消耗 OneThingAI 的 API 额度。

## 生成视频

同样用平常的话描述即可，提到 OneThingAI 或 Seedance。例如：

- **文字生成视频**：用 Seedance 生成一段 5 秒的视频，一只戴墨镜的猫在城市天台上跳舞，镜头缓慢推进
- **用图片当开头**（先附上图片）：用 Seedance 把这张图做成视频，海浪慢慢拍打岩石
- **首尾两张图**（附上两张图）：用 Seedance 生成从第一张图过渡到第二张图的视频
- **参考图片/视频/音频**：用 Seedance 参考这张产品图和这段音乐，生成一条果茶广告
- **换模型**：用 MiniMax-H3 生成一段 2K、5 秒的视频……；用通义万相生成……
- **Seedance 2.5 样片**：用 Seedance 2.5 先做个样片……；满意后说"用这个样片生成正式视频"

可以说明的选项：

- **清晰度、时长**：每个模型不同，见上方表格；超出范围插件会直接提示
- **画面比例**：16:9、4:3、1:1、3:4、9:16、21:9（万相不支持），或自动
- **声音**：默认会生成声音，不需要可以说"不要声音"
- **其他**：加水印、同时返回最后一帧图片、允许联网搜索

视频生成需要几分钟：

- 插件最多等待约 4 分钟。生成好后，回复里会有**本机视频链接，点击即可打开观看**，还有一个"下载视频"链接（对话中不能直接播放视频）。
- 如果 4 分钟后还没生成完，Codex 会告诉你任务 ID 和进度，稍后说"继续查询"即可，**不会重新生成、也不会重复收费**。
- 还在排队的任务可以说"取消这个视频任务"来取消；已经开始生成的任务不能取消。

本机的视频、音频文件最大 50 MB；更大的文件请使用网络链接。

> 视频生成费用比图片高，每次生成都会消耗 OneThingAI 的 API 额度。

## 图片和视频的显示与保存

- 生成的图片会**直接显示在对话中**；视频以链接的形式给出，点击打开。
- 默认**不会长期保存**：图片和视频只临时存放 24 小时，之后自动删除，旧对话里的图片和视频链接会失效。
- 想保留，就打开**永久保存**（见下方"修改设置"），图片和视频会保存到下面的文件夹：

| 系统 | 永久保存的位置 | 临时存放的位置 |
| --- | --- | --- |
| Mac | 图片 › OneThingAI（`~/Pictures/OneThingAI`） | `~/Library/Caches/OneThingAI/temp` |
| Windows | 图片 › OneThingAI（`C:\Users\你的用户名\Pictures\OneThingAI`） | `C:\Users\你的用户名\AppData\Local\OneThingAI\Temp` |
| Linux | `~/Pictures/OneThingAI` | `~/.cache/onethingai/temp` |

这两个位置都可以在配置文件中改成别的文件夹。文件夹路径最好只用英文、不要有空格，否则图片可能无法在对话中显示。

## 修改设置

修改设置时请 @ 插件，这样 Codex 能明确知道你要改的是插件的设置。

**方法一：直接在对话里说**，例如：

- @OneThingAI 多媒体生成 把默认模型改成 GIM3P4K
- @OneThingAI 多媒体生成 永久保存我生成的图片
- @OneThingAI 多媒体生成 开启开发者模式

**方法二：打开配置文件修改**。在对话里说 **@OneThingAI 多媒体生成 我想配置设置**，插件会打开配置文件，并在对话中列出当前的设置。改完保存即可，不需要重启。

常用设置：

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| `defaultModel` | `OIM25FE` | 默认使用的模型 |
| `enabledModels` | 全部启用 | 允许使用的图片模型 |
| `showImages` | `true` | 是否在对话中显示图片；`false` 时只给图片链接 |
| `saveToFolder` | `false` | 是否永久保存图片和视频 |
| `saveFolder` | 见上表 | 永久保存的文件夹 |
| `tempFolder` | 见上表 | 临时存放的文件夹 |
| `defaultVideoModel` | Seedance 2.0 Fast | 默认使用的视频模型 |
| `enabledVideoModels` | 全部启用 | 允许使用的视频模型；改成 `[]` 可关闭视频生成 |
| `videoWaitSeconds` | `240` | 生成视频时最多等待的秒数（0–280），超时后可稍后继续查询 |
| `developerMode` | `false` | 开发者模式（见下文） |
| `preferForAllImages` | `false` | 为 `true` 时，不提 OneThingAI 的图片请求也默认交给本插件 |

配置文件开头的"_说明"里也写了每一项的含义。接口地址等其他设置一般不需要修改。

配置文件位置：Mac / Linux 为 `~/.config/onethingai-plugin/config.json`，Windows 为 `C:\Users\你的用户名\.config\onethingai-plugin\config.json`。

## 开发者模式

开启后，每次生成或修改图片、生成视频（无论成功还是失败），都会在回复最后显示完整的请求和响应信息（视频会分别显示创建任务和最后一次查询）：请求地址、请求头、请求内容、响应头、响应内容和耗时。API Key 会被隐藏，图片数据会被省略。日志同时会保存到配置文件夹下的 `logs` 文件夹。

适合排查问题时使用，平时保持关闭即可。

## 更新插件

在 Codex 插件设置中，找到 **Personal OneThingAI**，点击 **Upgrade**，然后完全退出并重新打开 Codex，新建对话。插件页面会显示当前版本号。

更新不会影响你的配置文件和 API Key。

## 常见问题

**插件说没有可用的工具，或者没有反应？**
完全退出 Codex（Mac 按 Cmd+Q）后重新打开，并新建对话。还不行的话，确认电脑已安装 Node.js 20 或更高版本。

**说了画图，但 Codex 没有用 OneThingAI？**
在话里提到 OneThingAI，或者把 `preferForAllImages` 设为 `true`。

**图片没有显示在对话里？**
确认 `showImages` 为 `true`；检查保存文件夹的路径是否只包含英文、没有空格。图片文件仍会在临时或永久文件夹中。

**提示配置文件格式有误？**
通常是少了英文引号或逗号。按提示的行号检查，或者直接说"@OneThingAI 多媒体生成 我想配置设置"打开文件修改。

**提示 API Key 有误？**
确认只粘贴了密钥本身，前后没有空格，也没有换行。

**视频生成了很久还没好？**
视频通常需要几分钟。说"继续查询视频"即可，不会重复收费。也可以在配置文件中调整 `videoWaitSeconds`。

**Seedream 能用本机图片吗？**
可以。直接附上图片即可，插件会自动处理。图层拆分一次只能用一张 PNG 或 JPEG 图片。

## 版本记录

| 版本 | 更新内容 |
| --- | --- |
| 0.9.4 | WorkBuddy 版本移到单独的私有仓库 `eric-tylan/onethingai-workbuddy`（连接器、技能包、插件都在那里）；Claude 插件目录改为 `claude/onethingai-media` |
| 0.9.3 | 可安装到 Claude（桌面应用和 Claude Code）：插件目录增加 Claude 插件清单，仓库增加 Claude 插件市场 |
| 0.9.2 | 新增按 WorkBuddy 插件标准准备的 `workbuddy/onethingai-media`，可注册到 WorkBuddy 本地插件市场 |
| 0.9.1 | 可作为 WorkBuddy / CodeBuddy 插件安装 |
| 0.9.0 | 可作为 DeepSeek Harness 插件直接安装（添加插件里填仓库地址） |
| 0.8.1 | 新增 DeepSeek Harness（dsh）使用说明；技能说明兼容带前缀的工具名 |
| 0.8.0 | 新增图片模型 OIM25SBT、OIM2、GIM3P、GIM31F、GIM31F2K、GIM31F4K；新增视频模型 Seedance 2.0、2.0 Mini、2.5、MiniMax-H3、通义万相 Wan 3.0；新模型会自动启用 |
| 0.7.3 | 视频的在线链接改为"下载视频" |
| 0.7.2 | 插件内的技能也改名为"OneThingAI 多媒体生成"，描述涵盖图片和视频 |
| 0.7.1 | 插件改名为"OneThingAI 多媒体生成" |
| 0.7.0 | 新增视频生成（Seedance 2.0 Fast）：文字、首尾帧、参考图片/视频/音频生成视频 |
| 0.6.2 | Seedream 支持本机图片和 Base64 图片，按官方接口规则检查参数 |
| 0.6.1 | 修改图片时可以一次给多张图片 |
| 0.6.0 | 修改图片时直接上传图片文件 |
| 0.5.x | 新增永久保存/临时存放设置；说"我想配置设置"即可打开配置文件 |
| 0.4.x | 图片直接显示在对话中；开发者模式显示完整请求和响应 |
| 0.3.x | 在对话中完成首次设置，所有设置集中在一个配置文件 |

## 在 DeepSeek Harness（dsh）中使用

本仓库也是一个 dsh 插件。在 dsh 的 **添加插件** 里填 `git+ssh://git@github.com/eric-tylan/onethingai-plugins.git`（或本机克隆的文件夹路径）即可安装，配置和 API Key 与 Codex 共用。详细步骤和备用的手动配置方法见 [docs/deepseek-harness.md](docs/deepseek-harness.md)。

## 在 Claude 中使用

仓库里的 `claude/onethingai-media` 是 Claude 插件，配置和 API Key 与 Codex 共用。

- **Claude 桌面应用**：把对话里收到的 `onethingai-media.plugin` 文件点开，按 **安装/接受** 即可。
- **Claude Code**：运行
  ```
  /plugin marketplace add eric-tylan/onethingai-plugins
  /plugin install onethingai-media@personal-onethingai
  ```
  （Claude Code 2.1.275 及以上也可以一步安装：`/plugin install onethingai-media --marketplace eric-tylan/onethingai-plugins`。私有仓库需要本机 git 能访问 GitHub。）

装好后在新对话里说“设置 OneThingAI”。插件需要电脑上装有 Node.js 20 或以上。

## 在 WorkBuddy（CodeBuddy）中使用

WorkBuddy 版本放在单独的私有仓库 [eric-tylan/onethingai-workbuddy](https://github.com/eric-tylan/onethingai-workbuddy)，里面有连接器、可直接上传的技能包和 CodeBuddy 插件市场，安装步骤见该仓库的说明。配置和 API Key 与 Codex 共用。

---

### 给开发者

插件代码在 `plugins/onethingai-image-generation`。开发时在该目录运行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。发布前请重新运行 `npm run build`，提交生成的 `dist/server.cjs`，再在仓库根目录运行 `node scripts/sync-plugins.mjs --workbuddy <WorkBuddy 仓库目录>`，同时更新 Claude 插件目录和 WorkBuddy 仓库（加 `--check` 只检查是否同步）。

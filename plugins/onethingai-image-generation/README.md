# OneThingAI 多媒体生成

版本 0.7.1 提供本地 MCP 工具和图片路由 Skill。

- `onethingai_setup`：首次设置。创建本机配置文件 `config.json`（不存在时）并在文本编辑器中打开，由用户把 API Key 粘贴进去。
- `onethingai_get_settings`：查看默认模型、启用模型、Dev Mode、默认图片工具偏好、配置文件位置和密钥配置状态。
- `onethingai_update_settings`：保存本机偏好，保留文件中的密钥，不接受 API Key。
- `onethingai_image`：通过 OneThingAI HTTP 接口生成/编辑图片，省略 model 时使用默认模型。

## 首次使用

安装后新开对话，说"设置 OneThingAI"。插件会创建并打开 `~/.config/onethingai-plugin/config.json`，在 `"apiKey": ""` 的引号之间粘贴密钥并保存，回复"好了"即可。无需终端，密钥不经过聊天。

配置文件已预填全部设置：API 地址 `baseUrl`、接口路径 `endpoints`、默认模型 `defaultModel`（OIM25FE）、可选模型 `enabledModels`（三个全部启用）、`showImages`（true，在对话中显示图片）、`saveToFolder`（false：图片只临时放在 `tempFolder` 用于显示，24 小时后自动删除；true：永久保存到 `saveFolder`）、`saveFolder` 与 `tempFolder`（按 macOS/Windows/Linux 自动填入默认路径）、`developerMode`（false）、`preferForAllImages`（false）、`requestTimeoutSeconds`（120）。修改保存后下次调用即生效。`developerMode` 改为 true 即开启开发者模式：每次调用后打印完整的请求/响应头和请求/响应体（密钥隐藏、图片 base64 省略），日志同时保存在配置目录的 logs 文件夹。

密钥读取顺序：`ONETHINGAI_API_KEY`、`ONETHINGAI_API_KEY_FILE`、`config.json` 的 `apiKey`、旧版 `api-key` 文件。也可在终端运行 `node scripts/setup-key.js`（隐藏输入，写入同一配置文件）。文件未加密，macOS/Linux 权限为 600。可用 `ONETHINGAI_CONFIG_DIR` 修改目录。插件更新不覆盖用户配置。

需要 Node.js 20+。仓库已包含打包的 MCP 服务，安装使用不需要 npm install。开发时执行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。

模型参数和真实 API 响应尚未全面验证，测试使用模拟响应。OIM25FE、GIM3P4K（Gemini）编辑可传一张或多张图片：本机图片文件的完整路径、file:// 或 https:// 链接、data URL，插件读取后作为文件上传（只接受 PNG、JPEG、WebP、GIF，最大 25 MB）。Seedream 5.5 的 image 可传一张或多张：https 链接、data URL Base64 或本机图片（转换为 data URL），最多 10 张、每张最大 30 MB；图层拆分只能一张 PNG 或 JPEG。具体安装、更新和限制见仓库根目录 README。

# OneThingAI 图像生成

版本 0.2.0 提供本地 MCP 工具和图片路由 Skill。

- `onethingai_get_settings`：查看默认模型、启用模型、Dev Mode、默认图片工具偏好和密钥配置状态。
- `onethingai_update_settings`：保存本机偏好，不接受 API Key。
- `onethingai_image`：通过 OneThingAI HTTP 接口生成/编辑图片，省略 model 时使用默认模型。

默认模型为 OIM25FE，Dev Mode 和默认使用本插件均为关闭。三个模型默认全部启用。
设置通过对话工具修改，尚无原生 Codex 设置面板。“默认使用本插件”是 Skill 偏好，不能强制覆盖客户端策略或用户明确指定的其他工具。

API 请求统一使用 `Authorization: Bearer <API_KEY>`。由用户在交互终端运行 `node scripts/setup-key.js` 设置密钥；输入隐藏，本机独立文件不加密，macOS/Linux 权限为 600。也可向 MCP 进程提供 `ONETHINGAI_API_KEY` 或 `ONETHINGAI_API_KEY_FILE`。不要在聊天或工具参数中传入密钥。

本机数据保存在 `~/.config/onethingai-plugin/`，可用 `ONETHINGAI_CONFIG_DIR` 覆盖。插件更新不覆盖用户设置。

需要 Node.js 20+。仓库已包含打包的 MCP 服务，安装使用不需要 npm install。开发时执行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。

模型参数和真实 API 响应尚未全面验证，测试使用模拟响应。当前图片输入使用 URL；不要传入本地路径。具体安装、更新和限制见仓库根目录 README。

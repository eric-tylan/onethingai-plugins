# OneThingAI 多媒体生成（Codex 插件）

版本 0.9.10。安装、使用和设置说明见仓库根目录的 [README](../../README.md)。

MCP 工具：`onethingai_setup`（首次设置）、`onethingai_get_settings`、`onethingai_update_settings`、`onethingai_image`、`onethingai_video`、`onethingai_video_status`、`onethingai_video_cancel`。

API Key 的读取顺序：环境变量 `ONETHINGAI_API_KEY`，然后 `ONETHINGAI_API_KEY_FILE`，然后 `config.json` 里的 `apiKey`，最后是旧版的 `api-key` 文件。配置目录可以用 `ONETHINGAI_CONFIG_DIR` 修改。

`dist/server.cjs` 已经打包好，安装时不需要 `npm install`。开发时运行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。

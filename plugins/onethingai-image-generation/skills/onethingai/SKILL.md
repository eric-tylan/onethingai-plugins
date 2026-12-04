---
name: onethingai-image-generation
description: Use the local OneThingAI image plugin for generation, editing, reference-image generation, transparent PNGs, layer decomposition, and OCR.
---

# OneThingAI 图像生成

此插件提供 OneThingAI 的统一模型适配和请求执行核心。宿主集成时使用插件根目录中的 `src/index.js` 导出的 `createOneThingAIPlugin()`。

支持模型：

- `OIM25FE`：文本生成图像、图像编辑
- `GIM3P4K`：文本生成图像、单图编辑、多图编辑与融合
- `doubao-seedream-5-5-261028`：文本生成、参考图生成、透明背景、图层拆分和 OCR

凭据必须通过宿主的安全凭据存储注入，不能写入工具参数或源码。启用 Developer Mode 时，只显示经过脱敏的请求和响应调试信息。

API 响应、模型能力和未验证的上游字段必须按 `README.md` 和适配器中的 provisional 标记处理，不得虚构缺失的 API 契约。

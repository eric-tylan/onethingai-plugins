# OneThingAI 图像生成

这是一个无第三方依赖的 OneThingAI 图像生成插件核心实现。它提供：

- Bearer Token 凭据配置与安全存储接口
- OIM25FE、GIM3P4K、Seedream 5.5（豆包）模型适配
- 文本生成、图像编辑、参考图生成、图层拆分和 OCR 请求构造
- Developer Mode 调试信息与递归敏感数据/Base64 脱敏
- 面向宿主应用的配置、模型、工具注册接口

当前工作区没有既有插件框架，因此本实现保持宿主无关；宿主可以通过 `createOneThingAIPlugin()` 注入凭据存储、SDK/HTTP 执行器和工具注册器。

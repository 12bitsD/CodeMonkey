# DeepSeek Vision 文生图可行性评估

> 评估日期：2026-09-07
> 范围：DeepSeek 官方托管 API，以 Vision 指南、模型表和 API Reference 为准。

## 结论

**DeepSeek 官方 Vision API 不能替代 ConceptTree 现有的文生图服务。**

`deepseek-v4-flash-vision-exp` 的能力是“图片 + 文字输入，文字输出”：官方示例向 Chat Completions 传入 `image_url`，随后读取 `response.choices[0].message.content`。它适合描述图片、OCR 和分析图表，不会根据文字提示返回一张新图片。参见 [DeepSeek Vision 指南](https://api-docs.deepseek.com/guides/vision/)。

因此，仅把 `IMAGE_BASE_URL` 改成 `https://api.deepseek.com` 并把 `IMAGE_MODEL` 改成 `deepseek-v4-flash-vision-exp` **不可行**；现有生图调用会失败，并继续触发降级图。

## 官方 API 的能力边界

### 输入

Vision 模型接收图片和文字。Chat Completions 使用 `POST /chat/completions`，图片可通过以下方式传入：

- Base64 `data:` URL；
- 可公开访问的 HTTP(S) URL；
- Files API 上传后的 `file_id`。

官方指定的视觉模型是 `deepseek-v4-flash-vision-exp`，基础地址是 `https://api.deepseek.com`。请求结构及示例见 [Vision 指南](https://api-docs.deepseek.com/guides/vision/) 和 [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion/)。

### 输出

Chat Completions 官方响应结构中，助手消息的最终内容是 `choices[].message.content` 文本，可选附带 `reasoning_content` 和工具调用；没有图片 URL、Base64 图片或图片二进制字段。参见 [Chat Completions API 的 Responses 定义](https://api-docs.deepseek.com/api/create-chat-completion/#responses)。

Responses API 也是通过 `input_image` 传入图片，示例最终读取 `response.output_text`，同样是图片输入、文本输出。参见 [Responses API 的 Image Input](https://api-docs.deepseek.com/guides/responses_api/#image-input)。

### 没有官方托管文生图端点

DeepSeek 当前官方 API Reference 列出 Chat Completions、Responses、FIM Completion、Models、Balance 和 Files，没有 OpenAI 风格的 Images / `/images/generations` 端点。官方模型表也只说明视觉图片作为输入 token 计费。综合这两项官方信息可判断：官方托管 API 当前没有对外提供文生图。参见 [API Reference 导航](https://api-docs.deepseek.com/api/create-chat-completion/) 和 [Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing/)。

## 与 ConceptTree 现有实现的兼容性

现有 [`openai_compatible.py`](../../ConceptTree/backend/services/llm/providers/openai_compatible.py) 的 `generate_image()` 有两条路径：

1. OpenRouter 路径调用 `/chat/completions`，要求 `modalities: ["image", "text"]`，并期待 `message.images[].image_url.url`；
2. 其他 OpenAI 兼容路径调用 `client.images.generate()`，期待 Images API 返回 `b64_json` 或 `url`。

DeepSeek Vision 的官方契约与两条路径都不匹配：

| ConceptTree 期待 | DeepSeek Vision 实际提供 | 结果 |
| --- | --- | --- |
| `/images/generations` | 无该官方端点 | 调用失败 |
| 文字 prompt 生成新图片 | 必须传入已有图片供模型理解 | 能力方向相反 |
| `b64_json` / `url` / `message.images` | `message.content` 文本 | 无法解析为图片字节 |

这不是增加一个响应格式适配器就能解决的问题，而是服务端没有提供文生图能力。

## 相关限制

以 Chat Completions 的 Vision 用法为例：

- 支持 JPEG、PNG、GIF 和 WebP；
- Base64 或外部 URL 的单图上限为 32 MiB；Files API `file_id` 的单图上限为 64 MiB；
- 每次请求最多 600 张图；
- 单边最大 8192 px；一次请求包含 15 张或更多图片时降为 4096 px；
- Chat Completions 中图片只能位于 `user` 消息；
- 图片按尺寸转换为输入 token，缩放后每图最多约 384 token。

详见 [Vision 指南的 Limits 和 Restrictions](https://api-docs.deepseek.com/guides/vision/#limits)。

## 可行用法

DeepSeek Vision 可以作为另一个生图模型之后的辅助环节，例如：

- 检查生成图是否与课件概念一致；
- OCR 图中文字，检查中英文语言是否正确；
- 识别不应出现的文字或元素；
- 为图片生成替代文本和无障碍描述。

但 ConceptTree 仍需要一个真正支持文生图、并能返回图片 URL 或字节数据的独立提供方。

## 建议

1. **不要**把生产环境的 `IMAGE_BASE_URL` 直接改为 DeepSeek 官方 API。
2. 若目标是“不使用 GPT 生图”，应选择有正式文生图端点的模型或托管平台，再按其请求和响应契约为 `generate_image()` 增加专用适配器。
3. 若后续需要生图质量检查，可以把 DeepSeek Vision 作为独立验图步骤，但不应将它配置为 `IMAGE_PROVIDER`。

## 官方资料

- [DeepSeek Vision 指南](https://api-docs.deepseek.com/guides/vision/)
- [DeepSeek Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion/)
- [DeepSeek Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing/)
- [DeepSeek Responses API 指南](https://api-docs.deepseek.com/guides/responses_api/)

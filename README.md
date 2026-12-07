# OneThingAI Plugins

Private OneThingAI plugin marketplace for Codex desktop, with Bearer authentication, per-user model preferences and optional redacted debugging.

## Install on another machine

Requires Node.js 20+ on PATH and Git authentication for this private repository:

```sh
codex plugin marketplace add eric-tylan/onethingai-plugins --ref main
codex plugin add onethingai-image-generation@personal-onethingai
```

If GitHub SSH is configured instead of HTTPS authentication, use:

```sh
codex plugin marketplace add git@github.com:eric-tylan/onethingai-plugins.git --ref main
```

Older clients without `plugin add` can install through the Plugins Directory. Restart the desktop app and open a new chat after installation or an update. The committed `dist/server.cjs` bundles the MCP SDK and runtime dependencies; end users do not need npm install.

To refresh an existing Git marketplace and install the new version:

```sh
codex plugin marketplace upgrade personal-onethingai
codex plugin add onethingai-image-generation@personal-onethingai
```

## First-time setup

No terminal is needed. After installing, open a new chat and say "set up OneThingAI" (or just ask for an image with OneThingAI). The plugin then:

1. Creates `~/.config/onethingai-plugin/config.json` if it does not exist. Every setting is already filled in; only `apiKey` is empty.
2. Opens the file in the computer's text editor (TextEdit on macOS, Notepad on Windows, the default editor on Linux).
3. Asks the user to paste their API key between the quotes of `"apiKey": ""`, save, and reply "done". It then checks the file and continues.

Later, asking "@OneThingAI 图像生成 我想配置设置" opens the same file again and lists the current values (never the key) in chat. Single changes such as "turn on Dev Mode" are made directly without opening the file.

The key never goes through the chat. If the file has a typo, the plugin reports the line and column without showing the file's contents. An existing file is never overwritten.

## Config file

`config.json` is the single place for the key and all settings. Edits take effect on the next call; no restart is needed.

| Field | Default | Meaning |
| --- | --- | --- |
| `apiKey` | `""` | OneThingAI API key, without `Bearer`. |
| `defaultModel` | `OIM25FE` | Used when a request does not name a model. Must be in `enabledModels`. |
| `enabledModels` | all three | Selectable models: `OIM25FE`, `GIM3P4K`, `doubao-seedream-5-5-261028`. |
| `availableModels` | | Reference list of supported models; editing it has no effect. |
| `showImages` | `true` | Generated images are written to a file and the reply embeds them as `![](file:///…)` Markdown, which the Codex desktop app displays. `false` returns links only. |
| `saveToFolder` | `false` | `true` keeps images (videos later) permanently in `saveFolder`. `false` writes them to `tempFolder` only so the desktop app can display them; the plugin deletes its own files there after 24 hours. With `showImages` also `false`, nothing is written. |
| `saveFolder` | per OS, see below | Permanent folder. |
| `tempFolder` | per OS, see below | Display-only folder, cleaned automatically. |

Default folders, written into `config.json` as real paths when the file is created or upgraded:

| OS | `saveFolder` | `tempFolder` |
| --- | --- | --- |
| macOS | `~/Pictures/OneThingAI` | `~/Library/Caches/OneThingAI/temp` |
| Windows | `%USERPROFILE%\Pictures\OneThingAI` | `%LOCALAPPDATA%\OneThingAI\Temp` |
| Linux | `$XDG_PICTURES_DIR/OneThingAI` or `~/Pictures/OneThingAI` | `$XDG_CACHE_HOME/onethingai/temp` or `~/.cache/onethingai/temp` |

Folders must be full paths or start with `~`. Prefer paths with only ASCII characters and no spaces: the desktop app may not render images from others. Config files from older versions gain these fields automatically (the key and other values are kept); a 0.4.1 `imageDirectory` becomes `saveFolder`.
| `developerMode` | `false` | `true` appends a full log after every image call, successful or not: method, URL, all request and response headers, and both bodies. The log is also saved under `logs/` in the config folder. The key is shown as `[REDACTED]` and base64 image data is omitted. |
| `preferForAllImages` | `false` | `true` tells the skill to prefer this plugin for image requests that name no tool. |
| `authorizationMethod` | `bearer` | Only Bearer is supported. |
| `baseUrl` | `https://api-model.onethingai.com` | API address. Must be HTTPS. |
| `endpoints` | see below | Paths joined to `baseUrl`, or full HTTPS URLs. |
| `requestTimeoutSeconds` | `120` | 5 to 600. |

The `_说明` field holds editing notes in Chinese and is ignored. `ONETHINGAI_CONFIG_DIR` overrides the folder. The file is **not encrypted**; on macOS/Linux it is created with mode 600 in a mode-700 folder, and if an editor loosens its permissions the plugin restores 600 on the next read. On Windows, make sure the user folder's ACL restricts access. Nothing in this folder is synced through Git, and plugin updates do not touch it.

Settings can also be changed in chat ("set the OneThingAI default model to GIM3P4K", "enable OneThingAI Dev Mode") through `onethingai_update_settings`, which keeps the key in the file and never accepts one. API address, endpoints and timeout are edited only in the file.

### Other ways to provide the key

The key is looked up in this order: `ONETHINGAI_API_KEY`, the file named by `ONETHINGAI_API_KEY_FILE`, `apiKey` in `config.json`, then the older `api-key` file from 0.2.0. A variable exported in a terminal is not inherited by an already-running desktop app. Terminal users can also run `node scripts/setup-key.js` from the plugin folder; it hides input and writes the key into `config.json`. A 0.2.0 `settings.json` is carried into `config.json` on first setup.

## Image tool

`onethingai_image` accepts a prompt, optional model and operation, and model-specific options. With the default `baseUrl` and `endpoints` it sends requests to:

| Model | Operation | Endpoint |
| --- | --- | --- |
| OIM25FE / GIM3P4K | Generate | `https://api-model.onethingai.com/v2/openai/images/generations` |
| OIM25FE / GIM3P4K | Edit | `https://api-model.onethingai.com/v2/openai/images/edits` |
| Seedream | Generate / layer decomposition | `https://api-model.onethingai.com/api/v3/images/generations` |

OIM25FE and GIM3P4K (Gemini) take image bytes: `image` (one value or a list) and `images` together are the ordered input images, each a full local file path (an image attached in Codex, or a previous result's `savedTo`/`tempFile`), a `file://` or `https://` link, or a `data:image/...;base64` URL. The plugin reads each image and uploads it as a multipart file part with its real content type: `image` for one, repeated `image[]` for several. Seedream 5.5 takes `image` as one value or a list of `https://` links or `data:image/...;base64` URLs, sent as JSON; local files and `file://` links are read and sent as data URLs. Following the Seedream API: at most 10 reference images and 30 MB per image for generation; layer decomposition (`layers`, `ocr`) takes exactly one PNG or JPEG, makes the prompt optional and must not set `background`; `transparent` background needs `png`; `layer_decomposition_options.max_images` is 2–100; `optimize_prompt_options` (`mode: standard`) and `safety_identifier` (up to 64 characters) are passed through. These are checked before any request is sent. Only PNG, JPEG, WebP and GIF up to 25 MB are accepted, checked by content, so no other kind of file can be sent. The Dev Mode log describes uploaded images as `{ mediaType, bytes, content: "[image bytes omitted]" }`.

The configured Seedream model ID is `doubao-seedream-5-5-261028`. Its exact ID, model-specific optional parameters and response formats still need upstream validation. Image calls may incur API charges. No real image request has been tested or charged as part of this release.

MCP hosts such as Codex pass image content from a tool result to the model, not to the chat, so each result starts with reply instructions for the model: the Markdown lines to paste and, in Dev Mode, to print the log. Images are fetched from the returned HTTPS URLs (without the API key) or decoded from base64, up to 8 images of at most 20 MB each, and only when the bytes are PNG, JPEG, WebP or GIF; otherwise the URL is given instead. Dev Mode redacts credentials and omits base64/binary data from its log; usage counters such as `total_tokens` are shown. Requests reject redirects and have a 120-second timeout. An unsupported model operation fails without silently switching models.

## Development

```sh
cd plugins/onethingai-image-generation
npm ci --ignore-scripts
npm run build
npm test
```

Tests cover first-time setup and the config file (creation, key pasting, custom endpoints, Dev Mode from the file, broken-file reporting, migration), mocked endpoint/header behavior, default and explicit model selection, secret isolation, Dev Mode redaction, settings persistence, and an MCP client starting the packaged server, discovering tools and changing settings without credentials.

Source layout:

- `.agents/plugins/marketplace.json`: catalog
- `plugins/onethingai-image-generation/`: portable and compatibility manifests, MCP definitions, skills, source, packaged server and tests

Official packaging documentation: https://developers.openai.com/plugins/build/plugins

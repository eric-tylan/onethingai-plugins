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

## Preferences

Ask Codex to “show OneThingAI settings”, “set the OneThingAI default model to GIM3P4K”, “enable OneThingAI Dev Mode”, or “use OneThingAI by default for image requests”. The plugin provides `onethingai_get_settings` and `onethingai_update_settings`. These are conversational settings tools, not a native Codex settings panel.

| Setting | Default | Behavior |
| --- | --- | --- |
| Default model | OIM25FE | Used when a request does not explicitly select a model. |
| Enabled models | All three | The default must remain enabled. |
| Dev Mode | Off | On returns redacted request/response diagnostics. |
| Prefer OneThingAI for image requests | Off | On tells the skill to prefer this plugin for unspecified image-generation/editing requests. Explicit tool choices and host policies still take precedence. |

Preferences are saved per machine in `~/.config/onethingai-plugin/settings.json`, outside the versioned plugin cache. `ONETHINGAI_CONFIG_DIR` overrides that directory. Preferences and credentials are not synced through Git. This skill preference is not a global client switch and cannot forcibly override other tools or higher-priority instructions.

## Configure authentication

All OneThingAI API requests use `Authorization: Bearer <API_KEY>`. No OneThingAI SDK is required. From the plugin directory, run this command yourself in an interactive terminal:

```sh
node scripts/setup-key.js
```

The helper hides input and saves a separate `api-key` file under the per-user directory above. This file is **not encrypted**; on macOS/Linux it is created with mode 600 in a mode-700 directory. On Windows, ensure the user-directory ACL restricts access appropriately. The helper never accepts the key as a command-line argument. Do not paste keys into chat, tools, ordinary settings, source files, or Git.

Alternatively, supply `ONETHINGAI_API_KEY` or `ONETHINGAI_API_KEY_FILE` to the MCP server's environment. A variable exported in a terminal is not automatically inherited by an already-running desktop app. Environment credentials take priority over the key file. `onethingai_get_settings` reports only whether a credential is configured. A local file is reread for each request, so replacing it does not require reinstalling the plugin.

## Image tool

`onethingai_image` accepts a prompt, optional model and operation, and model-specific options. It sends requests to these endpoints:

| Model | Operation | Endpoint |
| --- | --- | --- |
| OIM25FE / GIM3P4K | Generate | `https://api-model.onethingai.com/v2/openai/images/generations` |
| OIM25FE / GIM3P4K | Edit | `https://api-model.onethingai.com/v2/openai/images/edits` |
| Seedream | Generate / layer decomposition | `https://api-model.onethingai.com/api/v3/images/generations` |

The configured Seedream model ID is `doubao-seedream-5-5-261028`. Its exact ID, model-specific optional parameters and response formats still need upstream validation. Image inputs currently use URLs; local files require a separate upload integration. Image calls may incur API charges. No real image request has been tested or charged as part of this release.

Dev Mode redacts credentials and omits base64/binary data from debug records. Generated image data remains available in normal results. Requests reject redirects and have a 120-second timeout. An unsupported model operation fails without silently switching models.

## Development

```sh
cd plugins/onethingai-image-generation
npm ci --ignore-scripts
npm run build
npm test
```

Tests cover mocked endpoint/header behavior, default and explicit model selection, secret isolation, Dev Mode redaction, settings persistence, and an MCP client starting the packaged server, discovering tools and changing settings without credentials.

Source layout:

- `.agents/plugins/marketplace.json`: catalog
- `plugins/onethingai-image-generation/`: portable and compatibility manifests, MCP definitions, skills, source, packaged server and tests

Official packaging documentation: https://developers.openai.com/plugins/build/plugins

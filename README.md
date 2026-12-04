# OneThingAI Plugins

Private plugin marketplace for development and testing.

## Install on another machine

Authenticate Git with an account that can read this private repository, then run:

```sh
codex plugin marketplace add eric-tylan/onethingai-plugins --ref main
codex plugin add onethingai-image-generation@personal-onethingai
```

If your Codex version has no `plugin add` command, use its Plugins Directory to install from the registered marketplace. Restart the desktop app and start a new chat after installation.

## Current status

This package contains skill instructions and a host-independent JavaScript library. It does not yet include an MCP server or executable integration connecting the library's tools to Codex. Installation does not make live image generation available automatically.

The five existing tests pass using mocked responses; live API behavior has not been tested. The configured models are OIM25FE, GIM3P4K, and doubao-seedream-5-5-261028. The full Seedream model ID and request/response fields still need upstream validation.

Known development issue: configure({apiKey}) currently retains the key in ordinary configuration returned by getConfig(). The default credential store is memory-only. Do not supply production credentials until this is fixed and secure host integration is implemented.

No API credentials are included. Keep credentials outside the repository.

## Layout

- `.agents/plugins/marketplace.json`: marketplace catalog
- `plugins/onethingai-image-generation/`: plugin source, manifest, skill and tests

## Tests

Requires Node.js 20 or newer:

```sh
cd plugins/onethingai-image-generation
node --test test/plugin.test.js
```

Official packaging documentation: https://developers.openai.com/plugins/build/plugins

# AuraBot · 大肥鱼

![AuraBot · 大肥鱼](assets/banner.svg)

AuraBot is a cross-platform chatbot framework for DeepSeek Harness. Give your bot a personality and a voice, let it remember what your friends like, and bring it into conversations on QQ, Telegram, and other platforms.

**[Read the docs →](https://aureth-labs.github.io/dsh-aurabot-qq-docs/)** · [Features](https://aureth-labs.github.io/dsh-aurabot-qq-docs/features/) · [FAQ](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/faq) · [简体中文](../README.md)

## Quick start

In DeepSeek Harness, open **Plugins → Add plugin**, paste the address below, then install and enable AuraBot. This link tracks V2 releases, including betas.

```text
https://github.com/aureth-labs/dsh-aurabot/releases/download/v2-latest/aurabot.tgz
```

[Installation guide](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/install-aurabot) · [Try the chat sandbox](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/platforms/sandbox) · [Connect a platform](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/platforms/)

## Development and contributions

Use the [`v2` branch of the main repository](https://github.com/aureth-labs/dsh-aurabot/tree/v2) for framework development and pull requests.

Locally, `pnpm install` checks npm's `latest` and `next` tags for the newest stable or RC version of Harness. Start with `pnpm dev`. Set `DSH_BIN` to pin an existing installation or `AURABOT_SKIP_HARNESS_UPDATE=1` to skip updates.

- [Write your first plugin](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/first-plugin) or browse the [API 3 reference](../packages/sdk/API.md).
- [Set up your development environment](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/develop-framework) to debug the framework and dashboard locally.
- Read the [contribution guide](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/contributing) before submitting code or documentation.

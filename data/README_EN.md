<div align="center">

<img src="assets/banner.svg" alt="Aurabot" width="100%" />

**An AI companion living in chat platforms · DeepSeek Harness plugin**

[简体中文](../README.md) · **English**

</div>

## What it is

Aurabot plugs DeepSeek Harness into chat platforms with a persistent persona, mood and memory.

v2 is a kernel plus plugins:

- every message goes through `command → middleware → llm`
- platform differences live in adapters; the kernel only knows an element tree (Satori-shaped)
- every capability is a plugin; registrations are disposed with it

```text
platform ⇄ adapter ⇄ pipeline ⇄ plugins
                        └─ DSH panel
```

## Quick start

```bash
pnpm install --frozen-lockfile
pnpm dev      # launch the DSH Web profile, load backend TypeScript and watch the panel
```

Enable the plugin in DSH and open the panel. There is **no setup wizard**: the panel opens on the
main view. Bot connections live on the "Bots" page; owner ids, command prefixes and allow lists are
global config.

## Chat sandbox

A built-in local Satori server plus a web chat room, enabled by default. Open "Chat sandbox" in the
sidebar or visit `http://127.0.0.1:5140/`. Messages exercise the real pipeline, plugins, model and
delivery path.

## Writing a plugin

Keep the community repository or a current plugin template next to `dsh-aurabot-qq-v2`. After installing the framework dependencies once, run `pnpm dev` at the plugin repository root. Set `AURABOT_FRAMEWORK_DIR` to the framework root if it lives elsewhere. This starts the same Harness Web profile and also watches this repository. Stop the previous instance with Ctrl+C before switching launchers.

Edit the package's `src/index.ts` under `data/modules/` or `modules/`. The framework loads the source directly and builds custom panels on demand. Only run trusted repositories. Safe mode, disabled plugins and installed packages with the same ID take precedence. For a new nested repository, run `pnpm clone owner/repository`, `pnpm new hello` and `pnpm dev` in the framework root instead. Sending `/hello` runs the local command with the current instance's greeting.

```ts
import { Schema, type Ctx } from '@aurabot/plugin-api'

export const name = 'hello'
export const config = Schema.object({ greeting: Schema.string().default('Hello') })

export function apply(ctx: Ctx) {
  ctx.command('hello').action(({ session }) => session.send(ctx.config.greeting))
}
```

Saving a TypeScript file in the package reloads the plugin and releases its previous registrations. Single-file ESM utilities can live at `modules/<id>.mjs`. Marketplace packages include a manifest and a built JavaScript entry. See the [plugin SDK](../packages/sdk/API.md) for the context, element tree, and adapter contracts.

## Development

With DeepSeek Harness installed, run `pnpm install --frozen-lockfile` and `pnpm dev` from the checkout. The launcher builds the frontend on first use and loads this checkout into the Web UI. Open the full login URL printed in the terminal and select **Aurabot** in the sidebar.

```bash
pnpm run check
pnpm run build
pnpm test
```

## Safety defaults

- Master switch is **off** by default: nothing is sent to a real platform until you turn it on
- The sandbox is local and not gated by the master switch
- Debug mode only affects log verbosity, never sending

## Issues

<https://github.com/aureth-labs/dsh-aurabot-qq/issues>

## License

[MIT](../LICENSE)

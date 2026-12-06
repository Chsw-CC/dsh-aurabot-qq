import { build } from 'esbuild'
import { copyFile, cp, mkdir } from 'node:fs/promises'
import { rollup } from 'rollup'
import { dts } from 'rollup-plugin-dts'
import { join } from 'node:path'

export async function bundleSdk(root, target, { collectSources = false } = {}) {
  await mkdir(target, { recursive: true })
  const runtime = await build({
    entryPoints: [join(root, 'packages/sdk/index.ts')],
    outfile: join(target, 'index.mjs'),
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    bundle: true, platform: 'node', target: 'node22', format: 'esm', legalComments: 'none',
    absWorkingDir: root, metafile: collectSources,
  })
  await cp(join(root, 'packages/sdk/types'), join(target, 'types'), { recursive: true })
  await copyFile(join(root, 'packages/sdk/aurabot.d.ts'), join(target, 'aurabot.d.ts'))
  // Bundle the shared framework types so the published SDK has no source-tree imports.
  const types = await rollup({
    input: join(root, 'packages/sdk/types/platform.d.ts'),
    plugins: [dts({ tsconfig: join(root, 'tsconfig.json'), respectExternal: true })],
    external: ['minato', 'cordis', '@deepseek-ai/schemastery'],
  })
  try {
    await types.write({ file: join(target, 'types/platform.d.ts'), format: 'es' })
  } finally {
    await types.close()
  }
  for (const file of ['package.json', 'API.md']) {
    await copyFile(join(root, 'packages/sdk', file), join(target, file))
  }
  await copyFile(join(root, 'LICENSE'), join(target, 'LICENSE'))
  if (collectSources) return [...Object.keys(runtime.metafile.inputs), ...types.watchFiles]
}

import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { rollup } from 'rollup'
import { dts } from 'rollup-plugin-dts'
import { join } from 'node:path'

export async function bundleSdk(root, target) {
  await mkdir(target, { recursive: true })
  await build({
    entryPoints: [join(root, 'packages/sdk/index.ts')],
    outfile: join(target, 'index.mjs'),
    bundle: true, platform: 'node', target: 'node22', format: 'esm', legalComments: 'none',
  })
  const types = await rollup({
    input: join(root, 'packages/sdk/aurabot.d.ts'),
    plugins: [dts({ tsconfig: join(root, 'tsconfig.json') })],
    external: ['minato', 'cordis'],
  })
  try {
    await types.write({ file: join(target, 'aurabot.d.ts'), format: 'es' })
  } finally {
    await types.close()
  }
  for (const file of ['package.json', 'API.md']) {
    await copyFile(join(root, 'packages/sdk', file), join(target, file))
  }
  await copyFile(join(root, 'LICENSE'), join(target, 'LICENSE'))
}

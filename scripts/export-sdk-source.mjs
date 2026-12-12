import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleSdk } from './bundle-sdk.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
if (!process.argv[2]) throw new Error('Pass a new directory for the SDK source package')
const target = resolve(process.argv[2])
await mkdir(target)
const scratch = await mkdtemp(join(tmpdir(), 'aurabot-sdk-inputs-'))
try {
  const inputs = await bundleSdk(root, scratch, { collectSources: true })
  await cp(scratch, join(target, 'dist/sdk'), { recursive: true })
  const files = new Set([
    'LICENSE',
    'tsconfig.json',
    'packages/sdk',
    'scripts/bundle-sdk.mjs',
    'scripts/build-plugin-sdk.mjs',
  ])
  for (const input of inputs) {
    const path = relative(root, resolve(root, input)).replaceAll('\\', '/')
    if (!path.startsWith('../') && !isAbsolute(path) && !path.split('/').includes('node_modules'))
      files.add(path)
  }
  for (const path of files) {
    await mkdir(dirname(join(target, path)), { recursive: true })
    await cp(join(root, path), join(target, path), { recursive: true })
  }
  const read = async (path) => JSON.parse(await readFile(join(root, path), 'utf8'))
  const sdk = await read('packages/sdk/package.json')
  const framework = await read('package.json')
  const dependencies = { ...sdk.dependencies }
  for (const name of [
    '@types/node',
    'esbuild',
    'rollup',
    'rollup-plugin-dts',
    'typescript',
    'undici',
  ]) {
    const range = framework.devDependencies[name] ?? framework.dependencies[name]
    if (!range) throw new Error('Missing framework dependency: ' + name)
    dependencies[name] = range
  }
  const manifest = {
    name: sdk.name,
    version: sdk.version,
    description: sdk.description,
    license: sdk.license,
    type: 'module',
    engines: sdk.engines,
    exports: { '.': { types: './dist/sdk/aurabot.d.ts', import: './dist/sdk/index.mjs' } },
    bin: { 'aurabot-build-sdk': './scripts/build-plugin-sdk.mjs' },
    dependencies,
  }
  await writeFile(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
} finally {
  await rm(scratch, { recursive: true, force: true })
}

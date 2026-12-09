import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { pluginPackage } from '../store/plugin-package.ts'
import { ID_RE, idDir } from './loader.ts'

export function createPlugin(id: string, displayName: string) {
  if (id.startsWith('@')) id = id.slice(1)
  if (!ID_RE.test(id))
    return { ok: false, message: '请输入小写插件名，例如 weather 或 team/weather' }
  const dir = idDir(id)
  if (existsSync(dir)) return { ok: false, message: '插件目录已存在' }
  const name = id.split('/').at(-1)
  const title = String(displayName || name)
  const parent = dirname(dir)
  mkdirSync(parent, { recursive: true })
  const stage = mkdtempSync(join(parent, '.new-'))
  try {
    const manifest = {
      name: pluginPackage(id),
      version: '0.1.0',
      type: 'module',
      main: './index.ts',
      scripts: { postinstall: 'aurabot-build-sdk' },
      devDependencies: {
        '@aurabot/plugin-api': 'github:aureth-labs/dsh-aurabot-qq-v2#plugin-api-latest',
      },
      aurabot: {
        api: 3,
        displayName: title,
        platforms: ['*'],
        capabilities: [],
        reloadOnConfig: true,
      },
    }
    writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
    const template = readFileSync(new URL('./templates/plugin.ts.tpl', import.meta.url), 'utf8')
    const values = { DISPLAY_NAME: title, COMMAND: name }
    const entry = template.replace(/\{\{(DISPLAY_NAME|COMMAND)\}\}/g, (_, key) =>
      JSON.stringify(values[key]),
    )
    writeFileSync(join(stage, 'index.ts'), entry)
    renameSync(stage, dir)
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true })
  }
  return { ok: true, dir, file: join(dir, 'index.ts'), message: '已创建 TypeScript 插件' }
}

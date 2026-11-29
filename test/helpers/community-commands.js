import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readZip } from '../../src/core/module/market/zip.ts'

// 使用社区仓库 release 脚本产出的原包，覆盖安装后的实际加载路径。
export function installOwnerCommands(root) {
  const dir = join(root, 'modules', 'commands')
  const zip = readFileSync(new URL('../fixtures/commands-v2.0.0-beta.1.zip', import.meta.url))
  for (const [name, data] of readZip(zip)) {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }
  return dir
}

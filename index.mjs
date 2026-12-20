import { existsSync, statSync } from 'node:fs'

const installer = 'https://github.com/aureth-labs/dsh-aurabot/releases/download/v2-latest/aurabot.tgz'
const present = (path) => {
  const file = statSync(new URL(path, import.meta.url), { throwIfNoEntry: false })
  return file?.isFile() && file.size > 0
}

async function load() {
  const entry = './lib/packages/app/index.js'
  if (present(entry)) {
    if (!present('./dist/client.js')) throw Error('AuraBot 控制台文件缺失，请重新安装 ' + installer)
    return import(new URL(entry, import.meta.url).href)
  }
  if (existsSync(new URL('./lib/revision.txt', import.meta.url)) || !present('./scripts/source-runtime.mjs'))
    throw Error('AuraBot 安装包不完整，请重新安装 ' + installer)
  try {
    const runtime = await import('./scripts/source-runtime.mjs')
    return await runtime.loadSource()
  } catch (error) {
    const reason = [error.code, error.message, error.stderr].join(' ')
    if (/ERR_OSSL_ENTROPY_SOURCE_STRENGTH_TOO_WEAK|entropy source strength too weak|1C8000BA/i.test(reason))
      throw Error('Node.js 无法获取安全随机数，AuraBot 源码启动失败。请检查 Node.js 环境或改用预编译包 ' + installer, { cause: error })
    if (reason.includes('ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING'))
      throw Error('当前 Node.js 无法加载安装目录中的 TypeScript，请改用预编译包 ' + installer, { cause: error })
    throw error
  }
}

export const { name, inject, apply } = await load()

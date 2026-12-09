// 给写模块的人的两份文件：接口说明（API.md）与类型提示（aurabot.d.ts），每次启动覆盖成当前版本。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { API_VERSION, PKG, DOC, DOC_SRC, TYPES, TYPES_SRC } from '../loader.ts'

export interface CreateDocsOptions {
  userDir: () => string
  version: string
}

export function createDocs({ userDir, version }: CreateDocsOptions) {
  /** 接口说明和类型提示放进 modules/（插件的东西，每次启动都覆盖成当前版本）。 */
  function installDocs(): void {
    try {
      mkdirSync(userDir(), { recursive: true })
      const doc = readFileSync(join(PKG, DOC_SRC), 'utf8')
        .replaceAll('{{VERSION}}', version)
        .replaceAll('{{API}}', String(API_VERSION))
      const dest = join(userDir(), DOC)
      if (!existsSync(dest) || readFileSync(dest, 'utf8') !== doc) writeFileSync(dest, doc, 'utf8')
      // Resolve beside the installed SDK so VSCode also finds its dependencies.
      const source = join(PKG, TYPES_SRC).replace(/\.d\.ts$/, '.js')
      let specifier = relative(userDir(), source).split(sep).join('/')
      if (!specifier.startsWith('.') && !specifier.includes(':')) specifier = './' + specifier
      const types = 'export * from ' + JSON.stringify(specifier) + '\n'
      const tdest = join(userDir(), TYPES)
      if (!existsSync(tdest) || readFileSync(tdest, 'utf8') !== types) writeFileSync(tdest, types, 'utf8')
    } catch (error) {}
  }

  function promptFor(id?: string): string {
    const dir = id ? join(userDir(), id) : userDir()
    return `帮我开发 AuraBot V2（接口 v${API_VERSION}）的单文件 JS 脚本插件（写入 ${join(userDir(), (id || '<id>') + '.js')}）或完整模块（${dir}）：\n`
      + `先完整读一遍「${join(userDir(), DOC)}」核对当前版本的接口，再参考 https://aureth-labs.github.io/dsh-aurabot-qq-docs/llms.txt 中的文件布局、开发与打包步骤。我的需求如下：\n`
      + '优先写单文件 ESM JS 脚本（data/modules/<id>.js，无需 package.json），使用 @aurabot/plugin-api、具名导出 name/description/usage/config/apply(ctx, config) 和 ctx.command 注册指令；按当前平台、机器人与会话寻址，配置用 Schema 描述。\n'
      + '【这里写你想让她多会什么、改成什么样】\n'
      + `只改 ${userDir()} 里的文件，不要动插件本身的代码；改完保存会自动重新加载，到面板「已安装」页看有没有报错，再告诉我怎么试。`
  }

  return { installDocs, promptFor }
}

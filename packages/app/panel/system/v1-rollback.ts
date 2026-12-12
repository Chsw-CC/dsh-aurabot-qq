import { realpathSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ROOT } from '../../../../src/core/support/util/root.ts'
import { dshHome } from '../../../../src/core/store/index.ts'

const name = 'dsh-aurabot-qq'
const version = '1.3.2'
// 锁定核对过的 V1 提交。主仓默认分支将来会指向 V2。
export const v1Spec = 'github:aureth-labs/dsh-aurabot-qq#18a2f68f895d1181b11141731941523460db6ef5'

export async function rollbackV1(ctx) {
  const manager = ctx?.get?.('pluginManager', false)
  const installed = (await manager?.listBundles?.())?.find((row) => row.name === name)
  if (
    !installed?.installed ||
    installed.availability !== 'profile' ||
    !installed.version?.startsWith('2.') ||
    process.env.AURABOT_DEV === '1'
  )
    throw Error(
      '当前由源码或外部启动器加载。已取消迁移，V1 数据未变。请关闭 V2，使用原 V1 启动方式。',
    )
  if (ctx.get('hmr', false)) {
    // DSH 热重载管理器拒绝覆盖正在运行的包。只允许宿主自己的 CLI 在已核对的 web 配置内替换。
    const bin = process.argv[1]
    const pkg = join(dshHome(), 'profiles', 'web', 'node_modules', name, 'package.json')
    if (
      !bin ||
      !/[\\/]dsh[\\/]lib[\\/]bin\.js$/.test(bin) ||
      realpathSync(dirname(pkg)) !== realpathSync(ROOT)
    )
      throw Error('无法确认当前 DSH 安装位置，请从原启动器恢复 V1。')
    await promisify(execFile)(
      process.execPath,
      [bin, 'plugin', '--profile', 'web', 'add', v1Spec, '--ignore-scripts'],
      { windowsHide: true, timeout: 180000 },
    )
    const actual = JSON.parse(readFileSync(pkg, 'utf8'))
    if (actual.name !== name || actual.version !== version) throw Error('V1 安装结果不符')
    return { ok: true, restart: true }
  }
  const result = await manager.installBundle(v1Spec, { enabled: true, expected: { name, version } })
  if (!['applied', 'restart-required'].includes(result?.application))
    throw Error('DSH 未能完成 V1 安装，请检查网络及插件管理。')
  return { ok: true, restart: result.application === 'restart-required' }
}

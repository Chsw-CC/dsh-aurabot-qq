import { requestStop } from './launcher-control.mjs'

try {
  console.log(await requestStop() ? '[dsh] AuraBot 已停止。' : '[dsh] 没有运行中的 AuraBot 启动器。')
} catch (error) {
  console.error('[dsh]', error.message)
  process.exitCode = 1
}

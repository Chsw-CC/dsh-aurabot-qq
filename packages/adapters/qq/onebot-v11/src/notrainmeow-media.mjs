// 仅由托管协议端的 Node 子进程预加载。上游 0.17/0.18 的 sendMediaCommand
// 省略了第三个参数，回落到 30 秒。只在内存中为这一个调用传入超时。
import { registerHooks } from 'node:module'
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const entry = pathToFileURL(realpathSync('index.mjs')).href
const mediaCall = /(async function sendMediaCommand\(command, body\) \{\s*const client = requireNativeMediaClient\(\);\s*let reply;\s*try \{\s*reply = await client\.send\(command, body)\);/
const hook = registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context)
    if (url !== entry) return result
    hook.deregister()
    const source = typeof result.source === 'string' ? result.source : Buffer.from(result.source).toString()
    if (source.includes('replyTimeoutMs = this.defaultReplyTimeoutMs') && mediaCall.test(source)) {
      return { ...result, source: source.replace(mediaCall, '$1, { replyTimeoutMs: 120000 });') }
    }
    console.warn('[aurabot-media] 未识别当前协议端的媒体调用，沿用协议端原有超时。')
    return result
  },
})

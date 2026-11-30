import { createHash, randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dataDir, ensureDir } from '../../../../src/core/store/index.ts'
import { tempRoot } from '../../../../src/core/store/temp.ts'
import { buildTokenizer } from '../../../../src/core/llm/wordpiece.ts'

// 句子完整性判断使用 AstrBot 消息防抖插件的 Small 模型：https://github.com/advent259141/astrbot_plugin_debounce
const repo = 'https://modelscope.cn/models/advent259141/astrbot_debouncer_small/resolve/master/'
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

async function modelAsset(path: string, sha: string) {
  const directory = ensureDir(dataDir('module-homes', 'chat', 'models', 'debouncer-small'))
  const dest = join(directory, path.split('/').at(-1)!)
  const cached = await readFile(dest).catch(() => null)
  if (cached && hash(cached) === sha) return cached
  // Reuse verified assets from installations that cached this model in the OS temp directory.
  const old = await readFile(join(tempRoot(), 'debouncer-small', sha)).catch(() => null)
  let bytes = old
  if (!old || hash(old) !== sha) {
    const response = await fetch(repo + path, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error('模型下载失败 HTTP ' + response.status)
    bytes = Buffer.from(await response.arrayBuffer())
  }
  if (!bytes || hash(bytes) !== sha) throw new Error('模型文件校验失败')
  const temp = dest + '.' + randomUUID()
  try {
    await writeFile(temp, bytes)
    await rename(temp, dest)
  } finally {
    await rm(temp, { force: true })
  }
  return bytes
}

async function loadClassifier() {
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1
  const [model, vocabulary] = await Promise.all([
    modelAsset('model/model.onnx', '07b3b3fcfa3bed4f06cdf6acb0a0e31c1c5cc479c0347a40ed6856eca44347f9'),
    modelAsset('tokenizer/vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'),
  ])
  const tokenize = buildTokenizer(vocabulary.toString('utf8'))
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  return async (text: string) => {
    const ids = BigInt64Array.from(tokenize(Array.from(text).slice(-60).join(''), 64), BigInt)
    const tensor = (data: BigInt64Array) => new ort.Tensor('int64', data, [1, ids.length])
    const result = await session.run({ input_ids: tensor(ids), attention_mask: tensor(new BigInt64Array(ids.length).fill(1n)) })
    const [wait, send] = result.logits.data as Float32Array
    return 1 / (1 + Math.exp(wait - send))
  }
}

let loading: ReturnType<typeof loadClassifier> | undefined
let retryAfter = 0

let inference = Promise.resolve()

export async function completionScore(text: string, current = () => true) {
  if (Date.now() < retryAfter) return undefined
  loading ??= loadClassifier().catch(error => {
    loading = undefined
    retryAfter = Date.now() + 60_000
    throw error
  })
  const predict = await loading
  // ONNX WASM uses one shared session. Drop superseded fragments before taking its slot.
  const result = inference.then(() => current() ? predict(text) : undefined)
  inference = result.then(() => {}, () => {})
  return result
}

// 短引子在口语里常是语法完整的一句，但说话人明确预告了下文。
export function isConversationLeadIn(text: string) {
  return /^(?:[哦噢喔哎诶啊嗯][，,、 ]*)?(?:对了|我(?:突然|刚刚|刚才)?想起来了|我想说(?:的是)?|是这样的|就是|比如(?:说)?|还有(?:一件事|个事)|话说)[，,。.…：:\s]*$/u.test(text)
}

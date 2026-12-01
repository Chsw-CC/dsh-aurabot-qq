import { parentPort, workerData } from 'node:worker_threads'
import { encode } from 'silk-wasm'

const result = await encode(workerData.audio, workerData.rate)
if (!result.duration || result.data.length <= 10) throw Error('音频没有可编码的语音帧')
parentPort.postMessage(result.data, [result.data.buffer])

import { parentPort, workerData } from 'node:worker_threads'
import { decode, encode } from 'silk-wasm'

const { operation, audio, rate } = workerData
const result = operation === 'decode' ? await decode(audio, rate) : await encode(audio, rate)
parentPort.postMessage(result, [result.data.buffer])

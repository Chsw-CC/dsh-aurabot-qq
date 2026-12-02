type AudioInput = ArrayBufferView | ArrayBuffer

export interface SilkAudioResult {
  data: Uint8Array
  /** 音频时长，单位为毫秒。 */
  duration: number
}

export interface SilkService {
  /** WAV 数据的采样率可填 0；裸 PCM 需指定采样率。 */
  encode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>
  decode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>
  getDuration(data: AudioInput, frameMs?: number): number
  isSilk(data: AudioInput): boolean
  isWav(data: AudioInput): boolean
  getWavFileInfo(data: AudioInput): {
    chunkInfo: { chunkId: string; dataOffset: number; dataLength: number }[]
    fmt: { formatCode: number; numberOfChannels: number; sampleRate: number; bytesPerSec: number; bytesPerFrame: number; bitsPerSample: number }
  }
  /** AuraBot 的文件接口：返回 QQ 可发送的腾讯 SILK 文件的绝对路径。 */
  transfer(absolutePath: string): Promise<string>
}

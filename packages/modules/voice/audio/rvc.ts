type CreateSongVoiceOptions = Partial<Record<'getConfig' | 'getSong' | 'dataDir' | 'log', any>>

export function createSongVoice({ getConfig, getSong, dataDir, log }: CreateSongVoiceOptions = {}) {
  return async function convertSpeech(file) {
    const c = getConfig().voice || {}
    if (!c.songVoice) return file
    const song = getSong && getSong()
    if (!song || typeof song.convertSpeech !== 'function') {
      log?.debug?.('翻唱模块没在跑，语音条不变声')
      return file
    }
    try {
      const out = await song.convertSpeech(file, {
        voice: String(c.songVoice),
        pitch: Number(c.songPitch) || 0,
        outDir: dataDir('voice-rvc'),
      })
      return out || file
    } catch (error) {
      const why = String(error && error.message ? error.message : error)
      log?.warn?.('语音条变声失败，用 TTS 原声：', why)
      throw error
    }
  }
}

// Record one mono channel. Keep the current microphone until another is clearly louder.
class SandboxMicrophone extends AudioWorkletProcessor {
  constructor() {
    super()
    this.active = 0
    this.levels = []
    this.buffer = new Int16Array(4096)
    this.used = 0
    this.frames = 0
    this.finished = false
    this.port.onmessage = () => this.finish()
  }
  finish() {
    if (this.finished) return
    this.finished = true
    if (this.used) this.port.postMessage(this.buffer.slice(0, this.used))
    this.port.postMessage('done')
  }
  process(inputs) {
    if (this.finished) return false
    let best = this.active
    for (let i = 0; i < inputs.length; i++) {
      const samples = inputs[i][0]
      let power = 0
      if (samples) for (const value of samples) power += value * value
      this.levels[i] = (this.levels[i] || 0) * 0.75 + 0.25 * power / (samples?.length || 1)
      if (this.levels[i] > (this.levels[best] || 0)) best = i
    }
    if (!inputs[this.active][0] || this.levels[best] > this.levels[this.active] * 1.6) {
      if (best !== this.active) this.port.postMessage({ active: best })
      this.active = best
    }
    const samples = inputs[this.active][0]
    if (!samples) return true
    for (const value of samples) {
      this.buffer[this.used++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767)
      if (this.used === this.buffer.length) {
        this.port.postMessage(this.buffer, [this.buffer.buffer])
        this.buffer = new Int16Array(4096)
        this.used = 0
      }
    }
    this.frames += samples.length
    if (this.frames >= Math.min(sampleRate * 120, 2500000)) this.finish()
    return !this.finished
  }
}
registerProcessor('sandbox-microphone', SandboxMicrophone)

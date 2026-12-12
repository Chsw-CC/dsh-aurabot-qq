import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createLocal } from '../../src/local/index.ts'
import { localMediaServices } from '../../src/local/services.ts'

const binaries = ['ffmpeg', 'ffprobe'].every(
  (name) => spawnSync(name, ['-version'], { windowsHide: true }).status === 0,
)
test(
  '自定义媒体脚本通过平台服务接口返回可解码的媒体',
  { skip: !binaries && '需要 FFmpeg 和 ffprobe' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'aurabot-script-test-'))
    const previous = process.env.AURABOT_DATA_DIR
    process.env.AURABOT_DATA_DIR = root
    t.after(async () => {
      if (previous === undefined) delete process.env.AURABOT_DATA_DIR
      else process.env.AURABOT_DATA_DIR = previous
      await rm(root, { recursive: true, force: true })
    })
    const config = () => ({
      local: { tts: true, asr: true, image: true, video: true, song: true },
      files: { maxMB: 4 },
    })
    const local = createLocal({ getConfig: config, log: console })
    const services = Object.fromEntries(
      localMediaServices(local, config).map(({ name, service }) => [name, service]),
    )
    await mkdir(local.dir(), { recursive: true })
    function generate(filename, source, options) {
      const path = join(root, filename)
      execFileSync(
        'ffmpeg',
        ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', source, ...options, path],
        { windowsHide: true },
      )
      return path
    }
    const audio = generate('tone.wav', 'sine=frequency=440:duration=1', ['-ar', '16000'])
    const picture = generate('frame.png', 'color=c=green:s=64x64', ['-frames:v', '1'])
    const movie = generate('clip.mp4', 'color=c=blue:s=64x64:d=1', ['-c:v', 'mpeg4'])
    const fixed = (path) => 'export default () => ({ file: ' + JSON.stringify(path) + ' })'
    async function script(slot, source) {
      await writeFile(local.pathOf(slot), source)
    }
    function duration(path) {
      return Number(
        execFileSync(
          'ffprobe',
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
          { windowsHide: true },
        ),
      )
    }
    await t.test('语音合成', async () => {
      await script('tts', fixed(audio))
      assert.equal(duration((await services.voice.speak('测试')).file), 1)
    })
    await t.test('生图', async () => {
      await script('image', fixed(picture))
      const [image] = await services.generateImage.generate('绿色方块')
      assert.equal(image.attrs.url, 'data:image/png;base64,' + (await readFile(picture, 'base64')))
    })
    await t.test('视频', async () => {
      await script('video', fixed(movie))
      const video = await services.generateVideo.generate('蓝色方块')
      assert.equal(video.attrs.url, 'data:video/mp4;base64,' + (await readFile(movie, 'base64')))
      assert.equal(duration(movie), 1)
    })
    await t.test('翻唱换声', async () => {
      await script(
        'song',
        "import { copyFile } from 'node:fs/promises'; export default async ({input,output}) => { await copyFile(input,output); return { file:output } }",
      )
      const result = await services.sing.convertSpeech(audio)
      assert.notEqual(result, audio)
      assert.equal(duration(result), 1)
    })
    await t.test('语音识别', async () => {
      await script(
        'asr',
        "import { readFile } from 'node:fs/promises'; export default async ({file}) => ({text:(await readFile(file)).toString('ascii',0,4)==='RIFF'?'固定识别内容':''})",
      )
      assert.equal(
        (await services.asr.recognize({ read: () => readFile(audio) })).text,
        '固定识别内容',
      )
    })
  },
)

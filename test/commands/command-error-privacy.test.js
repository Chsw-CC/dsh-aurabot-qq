import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
const { runBuiltin } = await import('../helpers/community-command-functions.js')
const { createSongStudio, songFailureReason } = await import(
  '../../packages/modules/song/studio/index.ts'
)
const errors = [
  'ENOENT C:\\Users\\Private\\config.json',
  'failed at /home/private/run.js:20:3',
  'Traceback \\wsl.localhost\\Ubuntu\\root\\secret',
  'const password = "hidden"; internal detail',
]
const owner = '10000001',
  cfg = normalize({
    enabled: true,
    owners: [{ platform: 'qq', userId: owner }],
    merge: { enabled: false },
    voice: { enabled: false },
  })
test('记忆返回失败对象也不能把内部原因拼进聊天', async () => {
  for (const message of errors) {
    const env = {
      getConfig: () => cfg,
      memory: { add: () => ({ ok: false, message }) },
      log: { warn() {} },
      commands: () => [],
    }
    const r = await runBuiltin(
      'remember',
      '测试',
      { kind: 'private', chatId: 'private:' + owner + '#qq/a', userId: owner },
      env,
    )
    assert.match(r, /未确认/)
    assert.doesNotMatch(r, /Private|private|wsl|Traceback|password|ENOENT|run\.js/)
  }
})
test('翻唱排队异常不透传，模型收到的失败概括不含路径代码', () => {
  for (const message of errors) {
    const s = createSongStudio({
      getConfig: () => {
        throw Error(message)
      },
      log: { warn() {} },
    })
    const result = s.request({ song: '红日' })
    assert.equal(result.ok, false)
    assert.match(result.message, /点歌未完成/)
    assert.doesNotMatch(
      result.message + songFailureReason(Error(message)),
      /Private|private|wsl|Traceback|password|ENOENT|run\.js/,
    )
  }
  assert.match(songFailureReason(Error('版权限制 /home/private/a')), /歌曲版本暂时下载不了/)
  assert.match(songFailureReason(Error('No module named private_lib')), /环境不完整/)
})

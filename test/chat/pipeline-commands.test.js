import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Pipeline } from '../../src/core/pipeline/index.ts'

test('指令：全角斜杠、大小写、中文名粘参数、别名去重列表', async () => {
  const pipe = new Pipeline()
  const hits = []
  const run = (s, args, name) => {
    hits.push([name, args])
  }
  const meta = {
    primary: 'remember',
    aliases: ['记住'],
    description: '记',
    authority: 5,
    module: 'commands',
  }
  pipe.command('remember', run, meta)
  pipe.command('记住', run, meta)
  const owner = (content) => ({ content, authority: 5 })
  await pipe.dispatch(owner('／记住 香菜'))
  await pipe.dispatch(owner('/记住我不吃香菜'))
  await pipe.dispatch(owner('/REMEMBER x'))
  assert.deepEqual(hits, [
    ['记住', '香菜'],
    ['记住', '我不吃香菜'],
    ['remember', 'x'],
  ])
  assert.deepEqual(
    pipe.list().map((c) => [c.name, c.aliases]),
    [['remember', ['记住']]],
  )
  assert.equal(pipe.resolve('/记住x').name, 'remember')
  assert.deepEqual(pipe.parseCommand('／记住 x／y'), { prefix: '/', command: '记住', args: 'x／y' })
})

test('权限不够：带前缀吞掉，委托判定放行；help 只列能用的', async () => {
  const granted = new Set()
  const pipe = new Pipeline({ grant: (s, info) => granted.has(info.name) })
  const hits = []
  pipe.command('reset', () => hits.push('reset'), { authority: 5, module: 'commands' })
  pipe.command('off', () => hits.push('off'), { authority: 5, module: 'commands' })
  pipe.onLlm(() => hits.push('llm'))
  const guest = (content) => ({ content, authority: 1 })
  assert.deepEqual(await pipe.dispatch(guest('/reset')), { handled: true, by: 'command' })
  granted.add('reset')
  await pipe.dispatch(guest('/reset'))
  await pipe.dispatch(guest('reset'))
  assert.deepEqual(hits, ['reset', 'reset'])
  assert.deepEqual(
    pipe.list(guest('')).map((c) => c.name),
    ['reset'],
  )
  await pipe.dispatch(guest('off'))
  assert.deepEqual(hits, ['reset', 'reset', 'llm'], '无前缀且没权限：当普通聊天')
})

test('配置页按注册实例展示可用指令，卸载后立即移除', () => {
  const pipe = new Pipeline()
  const stop = pipe.command('first', () => {}, { module: 'sample', instance: 'sample' })
  pipe.command('second', () => {}, { module: 'sample', instance: 'sample@two' })
  assert.deepEqual(
    pipe.list(undefined, 'sample').map((c) => c.name),
    ['first'],
  )
  assert.deepEqual(
    pipe.list(undefined, 'sample@two').map((c) => c.name),
    ['second'],
  )
  stop()
  assert.deepEqual(pipe.list(undefined, 'sample'), [])
  assert.equal(pipe.list()[0].module, 'sample')
})

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { upgradeSource } from '../../scripts/upgrade.mjs'
import { checkoutCommit, latestCheckoutCommit } from '../../src/core/runtime/revision.ts'

function repository(t) {
  const base = mkdtempSync(join(tmpdir(), 'aura-upgrade-'))
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  const root = join(base, 'local')
  const upstream = join(base, 'remote')
  const git = (cwd, ...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.org',
        '-c',
        'commit.gpgSign=false',
        ...args,
      ],
      { cwd, encoding: 'utf8', windowsHide: true },
    ).trim()
  function commit(cwd, value) {
    writeFileSync(join(cwd, 'source'), value)
    git(cwd, 'add', 'source')
    git(cwd, 'commit', '-qm', value)
  }
  git(base, 'init', '-q', '-b', 'v2', upstream)
  commit(upstream, 'base')
  git(base, 'clone', '-q', upstream, root)
  const url = pathToFileURL(upstream).href
  git(root, 'config', 'url.' + url + '.insteadOf', 'https://github.com/aureth-labs/dsh-aurabot.git')
  commit(upstream, 'latest')
  return { root, upstream, git, commit }
}

test('本地框架快进至 v2 最新提交，构建失败可重试且不改写 origin', async (t) => {
  const { root, upstream, git } = repository(t)
  const origin = git(root, 'remote', 'get-url', 'origin')
  assert.notEqual(checkoutCommit(root), checkoutCommit(upstream))
  assert.equal(await latestCheckoutCommit(root), checkoutCommit(upstream))
  const calls = []
  assert.throws(
    () =>
      upgradeSource(root, (...args) => {
        calls.push(args)
        if (args[0] === 'run') throw Error('模拟构建失败')
      }),
    /可重试 pnpm run upgrade/,
  )
  assert.equal(checkoutCommit(root), checkoutCommit(upstream))
  assert.equal(git(root, 'remote', 'get-url', 'origin'), origin)
  upgradeSource(root, (...args) => calls.push(args))
  const expected = [
    ['install', '--frozen-lockfile'],
    ['run', 'build'],
  ]
  assert.deepEqual(calls, [...expected, ...expected])
})

test('非 v2、工作区改动和本地分叉均不能被更新覆盖', (t) => {
  const { root, git, commit } = repository(t)
  const update = () => upgradeSource(root, () => assert.fail('不应安装依赖'))
  git(root, 'switch', '-qc', 'other')
  assert.throws(update, /v2 分支/)
  git(root, 'switch', '-q', 'v2')
  writeFileSync(join(root, 'source'), 'work')
  assert.throws(update, /未提交/)
  assert.equal(readFileSync(join(root, 'source'), 'utf8'), 'work')
  commit(root, 'local')
  const head = checkoutCommit(root)
  assert.throws(update, /无法快进/)
  assert.equal(checkoutCommit(root), head)
  assert.equal(readFileSync(join(root, 'source'), 'utf8'), 'local')
})

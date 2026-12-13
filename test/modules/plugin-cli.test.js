import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tempV2Dir } from '../helpers/v2-data.js'
import {
  buildDevelopmentPanel,
  developmentPlugins,
  linkedRepository,
} from '../../src/core/module/dev-repositories.ts'

test('clone 独立仓库，new 按仓库选择和 GitHub 作用域生成发布清单', () => {
  const cwd = tempV2Dir(join(tmpdir(), 'aurabot-cli-'))
  const root = join(cwd, 'plugins')
  const origin = join(cwd, 'fixture')
  mkdirSync(join(origin, 'modules'), { recursive: true })
  writeFileSync(join(origin, 'modules/.gitkeep'), '')
  mkdirSync(join(origin, 'examples/auto-reply/src'), { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: origin, stdio: 'pipe' })
  git('init', '-q')
  writeFileSync(join(origin, 'package.json'), JSON.stringify({ private: true }))
  writeFileSync(
    join(origin, 'examples/auto-reply/package.json'),
    JSON.stringify({
      name: '@aurabot-plugin/auto-reply',
      main: 'lib/index.js',
      type: 'module',
      aurabot: { api: 3 },
    }),
  )
  writeFileSync(join(origin, 'examples/auto-reply/src/index.ts'), 'export function apply() {}')
  git('add', '.')
  git(
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'user.name=Fixture',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture',
  )
  function run(script, lines, options = [], success = true) {
    const result = spawnSync(process.execPath, [resolve('scripts', script + '.mjs'), ...options], {
      cwd,
      input: lines.join('\n') + '\n',
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        AURABOT_DATA_DIR: join(cwd, 'profile'),
        GIT_ALLOW_PROTOCOL: 'file',
        GIT_CONFIG_COUNT: '2',
        GIT_CONFIG_KEY_0: 'url.' + pathToFileURL(origin).href + '.insteadOf',
        GIT_CONFIG_VALUE_0: 'https://github.com/alice/demo.git',
        GIT_CONFIG_KEY_1: 'url.' + pathToFileURL(origin).href + '.insteadOf',
        GIT_CONFIG_VALUE_1: 'https://github.com/bob/demo.git',
      },
    })
    assert.equal(result.status, success ? 0 : 1, result.stdout + result.stderr)
    return result.stdout + result.stderr
  }
  assert.match(run('new', [], [], false), /pnpm clone/)
  assert.match(run('clone', ['../escape'], [], false), /有效/)
  assert.match(run('clone', ['Alice', 'demo']), /modules.*examples/)
  assert.match(run('clone', ['alice/demo'], [], false), /已存在/)
  run('clone', [], ['bob/demo'])
  const repo = join(root, 'bob/demo')
  const linked = linkedRepository(repo)
  assert.ok(existsSync(join(repo, 'examples/auto-reply/src/index.ts')))
  assert.deepEqual(developmentPlugins(root), [])
  assert.deepEqual(developmentPlugins(join(cwd, 'empty'), linked), [])
  const output = run('new', ['2', '', '天气', 'y'], ['weather'])
  assert.match(output, /在哪个仓库.*名称.*显示名称.*是否涉及独立前端/s)
  assert.match(output, /pnpm install.*pnpm-lock.yaml/)
  assert.deepEqual(developmentPlugins(root, linked).map((p) => p.id), ['bob/weather'])
  const plugin = join(root, 'bob/demo/modules/weather')
  assert.ok(existsSync(join(plugin, 'src/index.ts')))
  assert.ok(existsSync(join(plugin, 'client/Panel.tsx')))
  const pkg = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8'))
  assert.equal(pkg.name, '@bob/weather')
  assert.equal(pkg.aurabot.displayName, '天气')
  assert.equal(pkg.main, 'lib/index.js')
  assert.equal(pkg.aurabot.panel, './dist/panel.js')
  assert.equal(existsSync(join(root, 'alice/demo/modules/weather')), false)
  run('new', ['alice/demo', 'weather', '', 'n'])
  assert.equal(existsSync(join(root, 'alice/demo/modules/weather/client')), false)
  run('new', ['alice/demo', 'auto-reply', '', 'n'])
  assert.deepEqual(developmentPlugins(root).map((p) => p.id), [
    'alice/auto-reply',
    'alice/weather',
    'bob/weather',
  ])
  assert.match(run('new', ['1', 'weather', '', 'n'], [], false), /重复|已存在/)
  assert.match(run('new', ['1', '../other', '', 'n'], [], false), /插件名限/)
})

test('平级仓库按 GitHub origin 统一作用域，嵌套仓库不重复扫描', () => {
  const project = tempV2Dir(join(tmpdir(), 'aurabot-origin-'))
  const root = join(project, 'plugins')
  const repo = join(root, 'team', 'example')
  const dir = join(repo, 'modules', 'hello')
  mkdirSync(dir, { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  git('init', '-q')
  git('remote', 'add', 'origin', 'git@github.com:Team/example.git')
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@aurabot-plugin/hello', type: 'module', aurabot: { api: 3 } }),
  )
  writeFileSync(join(dir, 'index.ts'), 'export function apply() {}')
  const link = linkedRepository(repo)
  assert.equal(link.owner, 'team')
  for (const path of [root, join(project, 'empty')])
    assert.deepEqual(
      developmentPlugins(path, link).map((p) => p.id),
      ['team/hello'],
    )
})

test('平级社区仓库的开发面板使用共享 React 入口，无需构建 dist', () => {
  const repo = tempV2Dir(join(tmpdir(), 'aurabot-panel-'))
  const dir = join(repo, 'data/modules/demo')
  const entry = join(dir, 'client/client.ts')
  mkdirSync(join(repo, 'scripts'))
  mkdirSync(join(dir, 'client'), { recursive: true })
  writeFileSync(join(repo, 'scripts/host-react.js'), 'export default React')
  writeFileSync(
    entry,
    "import React from 'react'; export default function Panel(){return React.version}",
  )
  const Panel = new Function('React', buildDevelopmentPanel(entry, dir))({ version: 'host' })
  assert.equal(Panel(), 'host')
  assert.equal(existsSync(join(dir, 'dist')), false)
})

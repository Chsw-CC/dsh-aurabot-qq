import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tempV2Dir } from '../helpers/v2-data.js'
import { developmentPlugins } from '../../src/core/module/dev-repositories.ts'

test('clone 独立仓库，new 按仓库选择和 GitHub 作用域生成发布清单', () => {
  const cwd = tempV2Dir(join(tmpdir(), 'aurabot-cli-'))
  const root = join(cwd, 'plugins')
  const origin = join(cwd, 'fixture')
  mkdirSync(join(origin, 'modules/example/src'), { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: origin, stdio: 'pipe' })
  git('init', '-q')
  writeFileSync(join(origin, 'package.json'), JSON.stringify({ private: true }))
  writeFileSync(
    join(origin, 'modules/example/package.json'),
    JSON.stringify({
      name: '@aurabot-plugin/example',
      main: 'lib/index.js',
      type: 'module',
      aurabot: { api: 3 },
    }),
  )
  writeFileSync(join(origin, 'modules/example/src/index.ts'), 'export function apply() {}')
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
  run('clone', ['Alice', 'demo'])
  assert.match(run('clone', ['alice/demo'], [], false), /已存在/)
  run('clone', [], ['bob/demo'])
  assert.deepEqual(
    developmentPlugins(root).map((p) => p.id),
    ['alice/example', 'bob/example'],
  )
  const output = run('new', ['2', '', '天气', 'y'], ['weather'])
  assert.match(output, /在哪个仓库.*名称.*显示名称.*是否涉及独立前端/s)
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
  assert.match(run('new', ['1', 'weather', '', 'n'], [], false), /重复|已存在/)
  assert.match(run('new', ['1', '../other', '', 'n'], [], false), /插件名限/)
})

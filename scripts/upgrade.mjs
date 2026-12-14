import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { reserveLauncher } from '../src/core/runtime/instance.ts'

const upstream = 'https://github.com/aureth-labs/dsh-aurabot.git'

export function upgradeSource(root, runPnpm) {
  const options = {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }
  function git(...args) {
    return execFileSync('git', args, {
      ...options,
      encoding: 'utf8',
      timeout: 180000,
      stdio: ['ignore', 'pipe', 'inherit'],
    }).trim()
  }
  function verify() {
    if (!existsSync(join(root, '.git'))) throw Error('请在主框架的 Git 源码仓库中运行。')
    if (git('branch', '--show-current') !== 'v2') throw Error('仅支持在主框架 v2 分支更新。')
    if (git('status', '--porcelain', '--untracked-files=normal'))
      throw Error('有未提交的改动或未跟踪文件，请先提交或暂存到 stash。')
    return git('rev-parse', '--verify', 'HEAD')
  }

  const before = verify()
  console.log('[AuraBot] 正在检查 GitHub v2 分支…')
  const origin = git('remote').split(/\s+/).includes('origin') && git('remote', 'get-url', 'origin')
  const official =
    /^(?:https:\/\/github\.com\/|git@github\.com:)aureth-labs\/dsh-aurabot(?:\.git)?\/?$/i.test(
      origin,
    )
  const ref = official ? 'refs/remotes/origin/v2' : 'refs/aurabot/github-v2'
  git(
    'fetch',
    '--no-tags',
    '--no-recurse-submodules',
    '--no-write-fetch-head',
    official ? 'origin' : upstream,
    'refs/heads/v2:' + ref,
  )
  const target = git('rev-parse', '--verify', ref + '^{commit}')
  if (verify() !== before) throw Error('检查期间本地提交已改变，请重试。')
  if (target !== before) {
    const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', before, target], options)
    if (ancestor.status !== 0)
      throw Error('本地提交领先、历史已分叉或历史不完整，无法快进。已保留本地源码。')
    git('merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', target)
    console.log('[AuraBot] ' + before.slice(0, 8) + ' → ' + target.slice(0, 8))
  } else {
    console.log('[AuraBot] 已是 GitHub v2 最新提交 ' + target.slice(0, 8))
  }
  try {
    runPnpm('install', '--frozen-lockfile')
    runPnpm('run', 'build')
  } catch (error) {
    throw Error(
      '源码已在 ' +
        target.slice(0, 8) +
        '，依赖安装或构建失败。修复后可重试 pnpm run upgrade。\n' +
        error.message,
    )
  }
  console.log('[AuraBot] 构建完成，运行 pnpm dev 启动。')
}

if (import.meta.main) {
  let release
  try {
    const pnpm = process.env.npm_execpath
    if (!pnpm) throw Error('请使用 pnpm run upgrade。')
    release = reserveLauncher()
    upgradeSource(join(import.meta.dirname, '..'), (...args) => {
      const script = /\.[cm]?js$/i.test(pnpm)
      execFileSync(script ? process.execPath : pnpm, script ? [pnpm, ...args] : args, {
        cwd: join(import.meta.dirname, '..'),
        stdio: 'inherit',
        windowsHide: true,
      })
    })
  } catch (error) {
    console.error('[AuraBot] 更新已停止。' + error.message)
    process.exitCode = 1
  } finally {
    release?.()
  }
}

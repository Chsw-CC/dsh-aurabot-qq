import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validCommit } from './update.ts'

export function checkoutCommit(root: string) {
  if (!existsSync(join(root, '.git'))) return ''
  try {
    const revision = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return validCommit(revision) ? revision : ''
  } catch {
    return ''
  }
}

export async function latestCheckoutCommit(root: string, signal?: AbortSignal) {
  const { stdout } = await promisify(execFile)(
    'git',
    ['ls-remote', '--exit-code', 'https://github.com/aureth-labs/dsh-aurabot.git', 'refs/heads/v2'],
    {
      cwd: root,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      windowsHide: true,
      timeout: 12000,
      signal,
    },
  )
  return stdout.trim().split(/\s+/)[0]
}

export function installedCommit(root: string) {
  const path = existsSync(join(root, 'lib/packages/app/index.js'))
    ? 'lib/revision.txt'
    : 'src/core/runtime/revision.txt'
  try {
    const revision = readFileSync(join(root, path), 'utf8').trim()
    return validCommit(revision) ? revision : ''
  } catch {
    return ''
  }
}

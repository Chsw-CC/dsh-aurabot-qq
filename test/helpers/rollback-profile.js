import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { cleanupDir } from './cleanup.js'

export function rollbackProfile(t, version) {
  const dir = mkdtempSync(join(tmpdir(), 'aura-rollback-'))
  t.after(() => cleanupDir(dir))
  const name = 'dsh-aurabot-qq'
  const file = join(dir, 'checked-v1.tgz')
  writeFileSync(file, 'checked')
  writeFileSync(join(dir, 'package.json'), '{}')
  const install = (archive) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ dependencies: { [name]: 'file:' + archive } }),
    )
    for (const part of [
      'src/host.js',
      'client/client.js',
      'cordis.patch.yml',
      'assets/dafeiyu.jpg',
      'package.json',
    ]) {
      const path = join(dir, 'node_modules', name, part)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, part === 'package.json' ? JSON.stringify({ name, version }) : 'fixture')
    }
  }
  return {
    install,
    profileContext: { dir, name: 'desktop' },
    prepareV1: async () => ({ file, version }),
  }
}

export async function waitForRollback(progress) {
  for (let i = 0; i < 150; i++) {
    if (!(await progress())?.busy) return
    await delay(10)
  }
  throw Error('回退任务未结束')
}

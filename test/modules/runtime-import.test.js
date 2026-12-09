import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('AuraBot startup imports only the Cordis 4 runtime', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'aurabot-startup-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const entries = ['./packages/app/index.ts']
  if (existsSync('lib/packages/app/index.js')) entries.push('./index.mjs')
  for (const entry of entries) {
    const script = `
      import { registerHooks } from 'node:module'
      import { readFileSync } from 'node:fs'
      registerHooks({ resolve(name, context, next) {
        if (name === '@koishijs/core' || name === '@cordisjs/plugin-http') throw Error('Unexpected legacy runtime: ' + name)
        const result = next(name, context)
        if (name === 'cordis') {
          const manifest = JSON.parse(readFileSync(new URL('../package.json', result.url), 'utf8'))
          if (!manifest.version.startsWith('4.')) throw Error('Unexpected Cordis ' + manifest.version)
        }
        return result
      } })
      if (typeof (await import(process.argv[1])).apply !== 'function') throw Error('Missing plugin entry')
    `
    const child = spawnSync(
      process.execPath,
      ['--import', './scripts/ts-resolution.mjs', '--input-type=module', '-e', script, entry],
      {
        env: { ...process.env, DSH_HOME: home, AURABOT_DATA_DIR: join(home, 'v2') },
        encoding: 'utf8',
        timeout: 30000,
      },
    )
    assert.equal(child.status, 0, child.stderr || child.error?.message)
  }
})

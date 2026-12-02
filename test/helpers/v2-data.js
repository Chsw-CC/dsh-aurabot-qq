import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { after } from 'node:test'
import { cleanupDir } from './cleanup.js'

const parents = new Set()
after(() => { for (const parent of parents) cleanupDir(parent) })

// Tests that seed files directly need the same version root as plugin readers.
export function tempV2Dir(prefix) {
  const parent = mkdtempSync(prefix)
  parents.add(parent)
  const root = join(parent, 'v2')
  mkdirSync(root)
  return root
}

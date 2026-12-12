import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULES_DIR = fileURLToPath(new URL('../../packages/modules', import.meta.url))
const CLIENT_DIR = fileURLToPath(new URL('../../client', import.meta.url))

function walk(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walk(path))
    else if (/\.tsx?$/.test(entry.name)) files.push(path)
  }
  return files
}

let cached = null

export function readClientSource() {
  if (cached === null) {
    const roots = readdirSync(MODULES_DIR)
      .map((name) => join(MODULES_DIR, name, 'web'))
      .filter(existsSync)
    cached = [CLIENT_DIR, ...roots]
      .flatMap(walk)
      .sort()
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
  }
  return cached
}

export function readClientFile(relativePath) {
  return readFileSync(join(CLIENT_DIR, relativePath), 'utf8')
}

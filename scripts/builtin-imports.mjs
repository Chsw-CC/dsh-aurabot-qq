import { parse } from 'acorn'
import { dirname, join, relative } from 'node:path'

export function resolveBuiltinImports(lib, file, code) {
  if (!file.endsWith('.js') || !code.includes('aurabot')) return code
  const local = relative(lib, file).replaceAll('\\', '/')
  if (!local.startsWith('packages/modules/')) return code
  const program = parse(code, { sourceType: 'module', ecmaVersion: 'latest' })
  const target = relative(dirname(file), join(lib, 'src/core/module/public-api.js')).replaceAll(
    '\\',
    '/',
  )
  for (const statement of program.body.reverse()) {
    if (statement.source?.value !== 'aurabot') continue
    code =
      code.slice(0, statement.source.start) +
      JSON.stringify(target) +
      code.slice(statement.source.end)
  }
  return code
}

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createImporter } from '../../src/core/module/importer.ts'
import { installOwnerCommands } from './community-commands.js'

const root = mkdtempSync(join(tmpdir(), 'aurabot-command-fixture-'))
const dir = installOwnerCommands(root)
const importer = createImporter(root)
await importer.load({ dir, file: join(dir, 'lib/index.js') })
const load = async (name) =>
  (await importer.load({ dir, file: join(dir, 'lib', name + '.js') })).mod
export const { runBuiltin } = await load('table')
export const { runGroupSettingsCommand, parseGroupSettingsCommand } =
  await load('group-settings-command')
export const { runPermissionsCommand } = await load('permissions-command')
process.once('exit', () => rmSync(root, { recursive: true, force: true }))

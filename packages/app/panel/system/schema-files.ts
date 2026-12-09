import { lstat, mkdir, readdir, realpath, open, link, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { fileLimitBytes } from '../../../../src/core/message/media/limits.ts'
import { randomUUID } from 'node:crypto'
import { dataDir } from '../../../../src/core/store/index.ts'
import { validPickerPath, type SettingsField } from '../../../../src/core/config/shape/schema.ts'

const BUILTIN_PATH_FIELDS: Record<string, SettingsField> = {
  'voice:["voxcpm","referenceAudio"]': {
    key: 'referenceAudio',
    label: '参考音频',
    type: 'path',
    path: {
      allowCreate: true,
      filters: ['.wav', '.mp3', '.ogg', '.m4a', '.aac', '.flac', '.opus', '.webm'],
    },
  },
}

function fieldAt(fields: SettingsField[], selector: string) {
  const steps = JSON.parse(selector)
  if (!Array.isArray(steps) || !steps.length || steps.length > 64) throw Error('字段路径无效')
  let field = fields.find((f) => f.key === steps[0])
  for (const step of steps.slice(1)) {
    if (step === null) field = field?.item
    else if (typeof step === 'number') field = field?.branches?.[step]
    else field = field?.fields?.find((f) => f.key === step)
  }
  if (field?.type !== 'path') throw Error('未声明文件选择器')
  return field
}

export function registerSchemaFiles(http, mods, getConfig) {
  http.route('/modules/schema-files', async (req) => {
    const q = http.query(req)
    const mod = mods.status().find((m) => m.id === q.id)
    if (!mod) throw Error('插件不存在')
    const builtinKey = `${mod.id}:${JSON.stringify(JSON.parse(q.field || '[]'))}`
    const field = BUILTIN_PATH_FIELDS[builtinKey] ?? fieldAt(mod.settings || [], q.field)
    if (q.instance && (!/^[\w-]+$/.test(q.instance) || !mod.instances?.some((i) => i.id === q.instance)))
      throw Error('实例不存在')
    const home = dataDir('modules-data', mod.id, ...(q.instance ? ['instances', q.instance] : []))
    const root = join(home, 'files')
    const folder = q.dir || ''
    if (folder && !validPickerPath('data/files/' + folder)) throw Error('目录无效')
    await mkdir(home, { recursive: true })
    await mkdir(root).catch((e) => {
      if (e.code !== 'EEXIST') throw e
    })
    let directory = root
    for (const part of ['', ...(folder ? folder.split('/') : [])]) {
      directory = join(directory, part)
      const stat = await lstat(directory)
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('目录无效')
    }
    if ((await realpath(directory)) !== join(await realpath(home), 'files', folder)) throw Error('目录超出范围')
    const filters = field.path?.filters || []
    const accepts = (name) =>
      !filters.length ||
      filters.includes('file') ||
      filters.some((ext) => ext.startsWith('.') && name.toLowerCase().endsWith(ext.toLowerCase()))
    if (req.method === 'GET') {
      const entries = (await readdir(directory, { withFileTypes: true })).filter(
        (e) => validPickerPath('data/files/' + e.name) && (e.isDirectory() || (e.isFile() && accepts(e.name))),
      )
      return { ok: true, entries: entries.map((e) => ({ name: e.name, directory: e.isDirectory() })) }
    }
    if (req.method !== 'POST' || !field.path?.allowCreate || field.disabled) throw Error('此字段不允许创建文件')
    const name = String(q.name || '')
    if (name.includes('/') || !validPickerPath('data/files/' + name)) throw Error('文件名无效')
    if (q.action === 'mkdir') {
      await mkdir(join(directory, name))
      return { ok: true }
    }
    if (q.action !== 'upload' || !accepts(name)) throw Error('不支持此文件类型')
    const limit = fileLimitBytes(getConfig())
    const pending = join(home, '.upload-' + randomUUID())
    const handle = await open(pending, 'wx', 0o600)
    let stored = name
    try {
      let size = 0
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk)
        size += bytes.length
        if (size > limit) throw Error('文件超过大小上限（' + limit / 1048576 + ' MB）')
        await handle.writeFile(bytes)
      }
      if (!size) throw Error('文件为空')
      await handle.close()
      // Publish the complete file in one operation, without replacing an existing selection.
      try {
        await link(pending, join(directory, stored))
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        stored = randomUUID() + '-' + name
        await link(pending, join(directory, stored))
      }
    } finally {
      await handle.close()
      await unlink(pending)
    }
    return { ok: true, path: ['data/files', folder, stored].filter(Boolean).join('/') }
  })
}

import { existsSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { UserModule } from '../loader.ts'
import { buildDevelopmentPanel, panelEntry } from '../dev-repositories.ts'

function version(file: string) {
  const stat = statSync(file, { bigint: true, throwIfNoEntry: false })
  return stat && `${stat.ctimeNs}:${stat.mtimeNs}:${stat.size}`
}

export function moduleChanges(
  installed: Map<string, UserModule>,
  importer: ReturnType<typeof import('../importer.ts').createImporter>,
  notify: (id: string, paths: string[], began: number, error?: Error) => void,
) {
  const owners = new Map<string, string>()
  const panels = new Map<string, { text: string; inputs: Map<string, string | undefined> }>()
  const revisions = new Map<string, number>()
  let serial = 0

  function index() {
    for (const [path, id] of owners) {
      const source = installed.get(id)
      if (source && path === (source.single ? source.file : source.dir)) continue
      importer.forget(path)
      panels.delete(id)
      if (source && (source.localDevelopment || revisions.has(id))) revisions.set(id, ++serial)
      else revisions.delete(id)
    }
    owners.clear()
    for (const [id, source] of installed)
      owners.set(source.single ? String(source.file) : source.dir, id)
  }

  function compile(id: string, entry: string) {
    const inputs = new Map<string, string | undefined>()
    const text = buildDevelopmentPanel(entry, installed.get(id)!.dir, (files) => {
      for (const file of files) inputs.set(file, version(file))
    })
    panels.set(id, { text, inputs })
    return text
  }

  function refresh(id: string, paths: string[]) {
    const source = installed.get(id)
    if (!source?.localDevelopment) return
    const began = Date.now()
    const entry = panelEntry(source.dir)
    try {
      if (entry) compile(id, entry)
      else panels.delete(id)
      revisions.set(id, ++serial)
      notify(id, paths, began)
    } catch (error) {
      notify(id, paths, began, error)
    }
  }

  function targets(files: Set<string> | null) {
    const selected = new Set<string>()
    const views = new Map<string, Set<string>>()
    function view(id: string, file: string) {
      if (!views.has(id)) views.set(id, new Set())
      views.get(id)!.add(file)
    }
    let discover = !files
    for (const file of files || []) {
      for (const dir of importer.consumers(file)) {
        const id = owners.get(dir)
        if (id) selected.add(id)
      }

      if (statSync(file, { throwIfNoEntry: false })?.isDirectory()) {
        if (
          !owners.has(file) &&
          (existsSync(join(file, 'package.json')) ||
            existsSync(join(file, '.git')) ||
            existsSync(join(file, 'modules')))
        )
          discover = true
        continue
      }
      let parent = file
      while (!owners.has(parent) && dirname(parent) !== parent) parent = dirname(parent)
      const id = owners.get(parent)
      const source = installed.get(id)
      if (!source) {
        if (
          basename(file) === 'package.json' ||
          !existsSync(file) ||
          (/\.[cm]?[jt]s$/.test(file) && !importer.consumers(file).size)
        )
          discover = true
        continue
      }
      const path = relative(source.dir, file)
      const top = path.split(sep)[0]
      if (source.localDevelopment) {
        if (top === 'client') {
          view(id, file)
          continue
        }
        if (top === 'dist' || (top === 'lib' && source.file === join(source.dir, 'src/index.ts')))
          continue
      }
      if (
        path === 'package.json' ||
        file === source.dir ||
        !existsSync(String(source.file)) ||
        (source.localDevelopment &&
          file === join(source.dir, 'src/index.ts') &&
          file !== source.file)
      )
        discover = true
      selected.add(id)
    }
    for (const [id, panel] of panels) {
      for (const [file, stamp] of panel.inputs)
        if ((!files || files.has(file)) && stamp !== version(file)) view(id, file)
    }
    for (const [id, paths] of views) refresh(id, [...paths])
    return discover ? null : selected
  }

  return {
    index,
    targets,
    revisions,
    panel: (id: string, file: string) => panels.get(id)?.text ?? compile(id, file),
  }
}

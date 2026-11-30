import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'

const hostRoot = () => resolve(process.env.DSH_HOME || join(homedir(), '.dsh'))
export const storageRoot = () =>
  resolve(process.env.AURABOT_DATA_DIR || join(hostRoot(), 'plugins-data', 'aurabot'))
const active = new Set<string>()

export function organized(root = storageRoot()) {
  if (!active.has(root) && existsSync(join(root, 'config/.layout-v2'))) active.add(root)
  return active.has(root)
}

const folders = ['logs', 'data', 'config', 'mappings']
const paths: Record<string, string> = {
  logs: 'logs',
  audit: 'logs/audit',
  chatlog: 'logs/chat',
  'config.json': 'config/import.json',
  modules: 'data/modules',
  'modules-data': 'data/plugins',
  'module-homes': 'data/homes',
  'sessions.json': 'mappings/sessions.json',
}

export function layoutPath(logical: string) {
  const [name, ...tail] = logical.split('/')
  if (!name) return 'data/framework'
  if (name === 'persona-data' && tail.length === 2 && tail[1] === 'sessions.json') {
    return 'mappings/personas/' + tail[0] + '/sessions.json'
  }
  if (name === 'persona-data' && tail[1] === 'chatlog') {
    return ['logs/personas', tail[0], 'chat', ...tail.slice(2)].join('/')
  }
  return [paths[name] || 'data/framework/' + name, ...tail].join('/')
}

function directory(path: string) {
  mkdirSync(path, { recursive: true })
  if (relative(path, realpathSync.native(path)) || !lstatSync(path).isDirectory()) {
    throw Error('数据目录必须是实际目录：' + path)
  }
}

export function prepareStorage() {
  const root = storageRoot()
  for (const protectedPath of [homedir(), hostRoot(), tmpdir(), process.cwd()]) {
    const child = relative(root, protectedPath)
    if (!child || (!isAbsolute(child) && child.split(/[\\/]/)[0] !== '..')) {
      throw Error('不能将宿主、系统或项目目录作为 AuraBot 数据目录')
    }
  }
  directory(root)
  const marker = join(root, 'config/.layout-v2')
  active.delete(root)
  for (const folder of folders) directory(join(root, folder))
  directory(join(root, 'data/framework'))

  // The lock also serializes startup against configuration backup and recovery.
  const lockFile = join(root, 'config/.lock.sqlite')
  const existingLock = lstatSync(lockFile, { throwIfNoEntry: false })
  if (existingLock && (!existingLock.isFile() || existingLock.nlink !== 1))
    throw Error('配置锁文件不是独立文件')
  const lock = new DatabaseSync(lockFile)
  try {
    lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    if (!existsSync(marker)) {
      const entries = readdirSync(root).filter((name) => !folders.includes(name))
      if (
        entries.length &&
        root !== join(hostRoot(), 'plugins-data', 'aurabot') &&
        existsSync(join(root, 'config.json'))
      ) {
        const source = join(root, 'config.json')
        if (!lstatSync(source).isFile()) throw Error('旧配置必须是普通文件')
        const config = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''))
        const known = [
          'ext',
          'modules',
          'owners',
          'inboundAccess',
          'persona',
          'ownerQQ',
          'chat',
          'workspaceDir',
        ]
        if (
          entries.some((name) => name !== 'config.json') &&
          !known.some((key) => Object.hasOwn(config, key))
        ) {
          throw Error('无法确认旧配置属于 AuraBot：' + root)
        }
      }
      if (
        entries.length &&
        !['config.json', 'config/import.json', 'config/global.json'].some((file) =>
          existsSync(join(root, file)),
        )
      ) {
        // Tests and older installs can have a message database before their first config save.
        const recognized =
          /^(?:modules(?:-data)?|module-homes|personas?|persona-data|sessions\.json|chatlog|audit|bots|dev-build\.(?:pid|lock)|(?:identity|memory|usage|database)\.sqlite(?:-wal|-shm)?|quotes\.db(?:-wal|-shm)?)$/
        if (entries.some((name) => !recognized.test(name)))
          throw Error('无法确认旧数据目录属于 AuraBot：' + root)
      }
      const move = (source: string, target: string) => {
        const item = lstatSync(source, { throwIfNoEntry: false })
        if (!item) return
        if (item.isSymbolicLink()) throw Error('旧数据路径不能是链接：' + source)
        if (lstatSync(target, { throwIfNoEntry: false })) throw Error('迁移目标已存在：' + target)
        directory(dirname(target))
        renameSync(source, target)
      }
      // Move the configuration last so interrupted migrations retain their proof of ownership.
      for (const name of entries.filter((name) => name !== 'config.json'))
        move(join(root, name), join(root, layoutPath(name)))
      const personas = join(root, layoutPath('persona-data'))
      if (existsSync(personas)) {
        directory(personas)
        for (const item of readdirSync(personas, { withFileTypes: true })) {
          if (!item.isDirectory() || item.isSymbolicLink()) continue
          for (const name of ['sessions.json', 'chatlog']) {
            move(
              join(personas, item.name, name),
              join(root, layoutPath('persona-data/' + item.name + '/' + name)),
            )
          }
        }
      }
      move(join(root, 'config.json'), join(root, layoutPath('config.json')))
      writeFileSync(marker, '2\n', { flag: 'wx' })
    }
    active.add(root)
  } finally {
    lock.close()
  }
}

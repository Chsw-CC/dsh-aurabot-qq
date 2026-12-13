import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  directory,
  repositoryModules,
  validOwner,
  validRepo,
} from '../src/core/module/dev-repositories.ts'
import { prompt, root } from './plugin-cli.mjs'

await prompt(async (ask) => {
  console.log('开发模式会自动加载仓库中的插件，请只克隆你信任的代码。')
  const input = process.argv[2] || (await ask('GitHub 用户名或组织名（也可输入 用户名/仓库名）'))
  const parts = input.replace(/^https:\/\/github\.com\//i, '').split('/')
  const owner = parts[0].toLowerCase()
  if (!validOwner(owner) || parts.length > 2) throw Error('请输入有效的 GitHub 用户名和仓库名')
  const name = (parts[1] || process.argv[3] || (await ask('GitHub 仓库名'))).replace(/\.git$/i, '')
  if (!validRepo(name)) throw Error('请输入有效的 GitHub 仓库名')
  const parent = join(root, owner)
  const target = join(parent, name)
  mkdirSync(root, { recursive: true })
  if (!directory(root)) throw Error('plugins 必须是实际目录')
  mkdirSync(parent, { recursive: true })
  if (!directory(parent)) throw Error('仓库的上级目录不能是链接')
  if (existsSync(target)) throw Error('目录已存在，未覆盖 ' + target)
  const stage = mkdtempSync(join(parent, '.clone-'))
  try {
    execFileSync(
      'git',
      ['clone', '--', 'https://github.com/' + owner + '/' + name + '.git', stage],
      { stdio: 'inherit', windowsHide: true },
    )
    if (!repositoryModules(stage))
      throw Error('未找到 modules 或 data/modules，请使用 AuraBot 插件模板创建仓库。')
    renameSync(stage, target)
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
  }
  const modules = relative(target, repositoryModules(target))
  console.log('已克隆到 ' + target)
  console.log(`开发模式只从 ${modules}/ 加载插件，忽略 examples/。运行 pnpm new <插件名称> 添加插件。`)
})

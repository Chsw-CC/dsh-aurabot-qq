import { repositories } from '../src/core/module/dev-repositories.ts'
import { createRepositoryPlugin } from '../src/core/module/scaffold.ts'
import { prompt, root } from './plugin-cli.mjs'

await prompt(async (ask) => {
  const repos = repositories(root)
  if (!repos.length)
    throw Error('尚无插件仓库。请先用 GitHub 模板创建自己的仓库，再运行 pnpm clone。')
  repos.forEach((repo, i) => console.log(i + 1 + '. ' + repo.slug))
  let repo
  do {
    const value = await ask(
      '在哪个仓库下新建插件？（输入编号或 用户名/仓库名）',
      repos.length === 1 ? '1' : '',
    )
    repo = repos.find(
      (item, i) => String(i + 1) === value || item.slug.toLowerCase() === value.toLowerCase(),
    )
    if (!repo) console.log('请选择列表中的仓库。')
  } while (!repo)
  const name = await ask('新建插件的名称是什么？（小写英文、数字和短横线）', process.argv[2])
  const title = await ask('显示名称是什么？', name)
  let answer
  do {
    answer = (await ask('是否涉及独立前端？[y/N]')).toLowerCase()
  } while (!['', 'y', 'yes', '是', 'n', 'no', '否'].includes(answer))
  const panel = ['y', 'yes', '是'].includes(answer)
  const result = createRepositoryPlugin(root, repo.slug, name, title, panel)
  if (!result.ok) throw new Error(result.message)
  console.log('\n已创建插件，编辑 ' + result.file)
  if (panel) console.log('独立前端 ' + result.panel)
  console.log(`请在 ${repo.dir} 运行 pnpm install，将插件和 pnpm-lock.yaml 一起提交。`)
  console.log('运行中的 pnpm dev 会自动加载。尚未启动时，在主框架仓库执行 pnpm dev。')
})

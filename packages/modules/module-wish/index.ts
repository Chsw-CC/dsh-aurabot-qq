import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { Schema } from '../../sdk/index.ts'
import { bool, defineTool, str } from '../../../src/tools/index.ts'
import { userDir } from '../../../src/core/module/loader.ts'
import {
  createWishStore,
  validateWishScript,
  writeAndLoadWishScript,
  type WishRecord,
} from './store.ts'

export const name = '模块心愿单'
export const tab = 'module-wish'
export const botScoped = false
export const description =
  '限定主人私聊触发：让 AI 把自己或主人提出的新功能写成 data/modules/<id>.js 单文件脚本，经主人确认后写入并热加载。'
export const usage =
  '仅在**主人私聊**中开放心愿单工具与 `/wish` 指令（群聊与非主人私聊不可见）。AI 可将自己想要或主人提出的新需求写成单文件 ESM 脚本草案（`export function apply(ctx) {}`），**绝不会未经同意直接写入磁盘**；待主人在本页点击「同意并写入」、发送 `/wish approve <id>` 或在私聊中明确回复同意后，才写入 `data/modules/<id>.js` 并自动重载（加载报错自动回滚）。'

export const config = Schema.object({
  autoEnableOnApprove: Schema.boolean().default(true).title('主人同意写入后自动启用脚本'),
  allowChatApprove: Schema.boolean().default(true).title('允许在主人私聊中经明确回复后直接写入'),
})

interface ModulesService {
  sync?: () => Promise<void>
  status?: () => Array<{ id: string; error?: string; running?: boolean }>
  dir?: () => string
}

function isOwnerPrivateWhere(where: {
  target?: { type?: string }
  chat?: { kind?: string }
  session?: { authority?: number; isPrivate?: boolean }
}): boolean {
  const isPrivate =
    where?.target?.type === 'private' ||
    where?.chat?.kind === 'private' ||
    where?.session?.isPrivate === true
  const authority = Number(where?.session?.authority ?? 0)
  return isPrivate && authority >= 4
}

function summarizeWish(item: WishRecord) {
  return {
    id: item.id,
    title: item.title,
    scriptId: item.scriptId,
    targetFile: `data/modules/${item.scriptId}.js`,
    description: item.description,
    requestedBy: item.requestedBy,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(item.approvedAt ? { approvedAt: item.approvedAt } : {}),
    ...(item.installedFile ? { installedFile: item.installedFile } : {}),
    ...(item.rejectReason ? { rejectReason: item.rejectReason } : {}),
    ...(item.error ? { error: item.error } : {}),
  }
}

export function apply(ctx: PluginContext) {
  const store = createWishStore(ctx.dataDir('wishes.json'))

  function modulesHooks() {
    const modSvc = ctx.get?.('modules') as ModulesService | undefined
    const modulesDir = modSvc?.dir ? modSvc.dir() : userDir()
    return {
      modulesDir,
      sync: modSvc?.sync ? () => modSvc.sync!() : undefined,
      status: modSvc?.status ? () => modSvc.status!() : undefined,
      enableModule: (id: string) => {
        const prev = ctx.root?.config?.modules?.[id]
        ctx.root?.update?.((cfg) => ({
          ...cfg,
          modules: { ...cfg.modules, [id]: { ...(cfg.modules?.[id] || {}), enabled: true } },
        }))
        return {
          restore: () => {
            ctx.root?.update?.((cfg) => {
              const nextModules = { ...(cfg.modules || {}) }
              if (prev) nextModules[id] = prev
              else delete nextModules[id]
              return { ...cfg, modules: nextModules }
            })
          },
        }
      },
    }
  }

  async function approveById(idOrScript: string, opts: { autoEnable?: boolean } = {}) {
    const item = store.findByIdOrScript(idOrScript)
    if (!item) return { ok: false, message: `未找到心愿单条目：${idOrScript}` }
    const autoEnable = opts.autoEnable ?? ctx.config.autoEnableOnApprove !== false
    const result = await writeAndLoadWishScript(item.scriptId, item.code, modulesHooks(), {
      autoEnable,
    })
    if (!result.ok) {
      const errMsg = result.message || '未知错误'
      const failed = store.markFailed(item.id, errMsg)
      return { ok: false, message: `写入或加载失败（已自动回滚）：${errMsg}`, wish: failed }
    }
    const relativeFile = result.relativeFile || `data/modules/${item.scriptId}.js`
    const approved = store.markApproved(item.id, relativeFile)
    ctx.logger?.info?.(`模块心愿单已同意并写入 ${relativeFile}（${item.id}）`)
    return {
      ok: true,
      message: `已写入 ${relativeFile}${autoEnable ? ' 并启用加载' : '（当前未自动启用，可在已安装页面开启）'}`,
      wish: approved,
      file: relativeFile,
    }
  }

  const base = '/module-wish'
  const panel = { access: 'panel' as const }

  ctx.server.get(
    base + '/list',
    (req) => {
      const q = ctx.server.query(req)
      const status = String(q.status || 'all')
      return { ok: true, items: store.list(status), stats: store.stats() }
    },
    panel,
  )

  ctx.server.post(
    base + '/propose',
    async (req) => {
      try {
        const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
          string,
          unknown
        >
        const { wish, updated } = store.propose({
          title: String(body.title || ''),
          description: String(body.description || ''),
          scriptId: String(body.scriptId || ''),
          code: String(body.code || ''),
          requestedBy: body.requestedBy === 'ai' ? 'ai' : 'owner',
        })
        return { ok: true, wish, updated, stats: store.stats() }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : '提交心愿失败' }
      }
    },
    panel,
  )

  ctx.server.post(
    base + '/update',
    async (req) => {
      try {
        const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
          string,
          unknown
        >
        const wish = store.update(String(body.id || ''), {
          title: body.title !== undefined ? String(body.title) : undefined,
          description: body.description !== undefined ? String(body.description) : undefined,
          scriptId: body.scriptId !== undefined ? String(body.scriptId) : undefined,
          code: body.code !== undefined ? String(body.code) : undefined,
        })
        return { ok: true, wish, stats: store.stats() }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : '保存修改失败' }
      }
    },
    panel,
  )

  ctx.server.post(
    base + '/approve',
    async (req) => {
      const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
        string,
        unknown
      >
      const id = String(body.id || '').trim()
      if (
        body.code !== undefined ||
        body.scriptId !== undefined ||
        body.title !== undefined ||
        body.description !== undefined
      ) {
        try {
          store.update(id, {
            title: body.title !== undefined ? String(body.title) : undefined,
            description: body.description !== undefined ? String(body.description) : undefined,
            scriptId: body.scriptId !== undefined ? String(body.scriptId) : undefined,
            code: body.code !== undefined ? String(body.code) : undefined,
          })
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : '代码校验未通过' }
        }
      }
      const autoEnable = typeof body.autoEnable === 'boolean' ? body.autoEnable : undefined
      const res = await approveById(id, { autoEnable })
      return { ...res, stats: store.stats() }
    },
    panel,
  )

  ctx.server.post(
    base + '/reject',
    async (req) => {
      try {
        const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
          string,
          unknown
        >
        const wish = store.reject(String(body.id || ''), String(body.reason || ''))
        return { ok: true, wish, stats: store.stats() }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : '拒绝失败' }
      }
    },
    panel,
  )

  ctx.server.post(
    base + '/delete',
    async (req) => {
      const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
        string,
        unknown
      >
      const removed = store.remove(String(body.id || ''))
      return removed
        ? { ok: true, stats: store.stats() }
        : { ok: false, message: '未找到要删除的心愿' }
    },
    panel,
  )

  ctx
    .command('wish [action:string] [id:string] [reason:text]')
    .description('主人私聊管理模块心愿单（list / approve / reject）')
    .authority(4)
    .action(async ({ session }, action, id, reason) => {
      if (!session?.isPrivate || !(Number(session.authority) >= 4)) return
      const op = String(action || 'list')
        .trim()
        .toLowerCase()
      if (op === 'list' || op === 'ls') {
        const pending = store.list('pending')
        if (!pending.length) {
          await session.send('当前没有待审核的模块心愿。')
          return
        }
        const lines = pending
          .slice(0, 10)
          .map(
            (item) =>
              `- ${item.id} | ${item.title} -> data/modules/${item.scriptId}.js${item.description ? `（${item.description}）` : ''}`,
          )
        await session.send(
          `待审核的模块心愿（共 ${pending.length} 条）：\n${lines.join('\n')}\n发送 /wish approve <id> 同意写入，或 /wish reject <id> 拒绝。`,
        )
        return
      }
      if (op === 'approve' || op === 'ok') {
        if (!id) {
          await session.send('用法：/wish approve <心愿id或脚本id>')
          return
        }
        const res = await approveById(id)
        await session.send(res.message)
        return
      }
      if (op === 'reject' || op === 'no') {
        if (!id) {
          await session.send('用法：/wish reject <心愿id或脚本id> [原因]')
          return
        }
        const target = store.findByIdOrScript(id)
        if (!target) {
          await session.send(`未找到心愿单条目：${id}`)
          return
        }
        store.reject(target.id, reason || '')
        await session.send(`已拒绝心愿「${target.title}」(${target.id})。`)
        return
      }
      await session.send('用法：/wish list | /wish approve <id> | /wish reject <id> [原因]')
    })
  ;(ctx.reminder?.add ?? ctx.prompt)((where) =>
    isOwnerPrivateWhere(where)
      ? '【模块心愿单（仅主人私聊）】当你自己想新增功能，或主人让你写一个单文件 JS 插件脚本（data/modules/<id>.js，ESM 格式并具名导出 export function apply(ctx) {}）时，先调用 aura-tool-wish_propose 提交草案并向主人说明功能与目标文件名；未经主人在后续回复中明确同意（或主人在控制台 /wish approve 批准），绝对不要直接写入 data/modules/ 或调用 aura-tool-wish_approve。'
      : '',
  )

  const toolNames = ['wish_propose', 'wish_list', 'wish_update', 'wish_approve', 'wish_reject']

  ctx.tool((where) => {
    if (!isOwnerPrivateWhere(where)) return []
    const permitted = () =>
      isOwnerPrivateWhere(where) &&
      (typeof ctx.turnFromOwner !== 'function' || ctx.turnFromOwner(where.sessionId))
    const currentTurnKey = () => String(where.session?.messageId || where.sessionId || '')

    return [
      defineTool({
        name: 'wish_propose',
        description:
          '仅主人私聊：将自己或主人提出的新功能写成 data/modules/<script_id>.js 单文件 ESM 脚本草案并加入「模块心愿单」待审核（不会直接写入磁盘）。提交后必须先向主人介绍功能、触发方式与文件名，等待主人明确同意。',
        properties: {
          title: str('模块展示名称，例如「每日摸鱼倒计时」'),
          script_id: str(
            '脚本文件名 ID（2~40 位小写字母/数字/连字符，字母开头），最终会写入 data/modules/<script_id>.js',
          ),
          description: str('简明说明该脚本的功能、注册的指令/工具/事件与使用方式'),
          code: str(
            '完整的单文件 ESM JavaScript 代码，必须具名导出 export function apply(ctx) {}，禁止 ../ 越界导入',
          ),
          requested_by: {
            type: 'string',
            enum: ['ai', 'owner'],
            description: '提出方：ai（自己想要）或 owner（主人提出）',
          },
        },
        required: ['title', 'script_id', 'description', 'code'],
        execute: async (args) => {
          if (!permitted()) return { ok: false, message: '模块心愿单仅限主人私聊使用。' }
          try {
            const { wish, updated } = store.propose({
              title: String(args.title || ''),
              scriptId: String(args.script_id || ''),
              description: String(args.description || ''),
              code: String(args.code || ''),
              requestedBy: args.requested_by === 'owner' ? 'owner' : 'ai',
              proposedTurnKey: currentTurnKey(),
            })
            return {
              ok: true,
              message: `${updated ? '已更新' : '已提交'}心愿草案「${wish.title}」(${wish.id})，目标文件 data/modules/${wish.scriptId}.js，当前状态：待主人审核（尚未写入磁盘）。请向主人简述功能并等待主人明确同意（主人可直接在私聊回复同意、发送 /wish approve ${wish.id}，或在控制台「模块心愿单」页面审阅并批准）。`,
              wish: summarizeWish(wish),
            }
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : '草案校验失败' }
          }
        },
      }),
      defineTool({
        name: 'wish_list',
        description: '仅主人私聊：查看模块心愿单中的草案与历史记录。',
        properties: {
          status: {
            type: 'string',
            enum: ['all', 'pending', 'approved', 'rejected', 'failed'],
            description: '按状态筛选，默认 all',
          },
        },
        required: [],
        execute: async (args) => {
          if (!permitted()) return { ok: false, message: '模块心愿单仅限主人私聊使用。' }
          const items = store
            .list(String(args.status || 'all'))
            .slice(0, 20)
            .map(summarizeWish)
          return { ok: true, stats: store.stats(), items }
        },
      }),
      defineTool({
        name: 'wish_update',
        description:
          '仅主人私聊：按主人意见或报错信息修改心愿单草案的代码、标题或说明（不会直接写入磁盘）。',
        properties: {
          id: str('心愿单 ID（如 wish-a1b2c3）或脚本 ID'),
          title: str('更新后的展示名称（可选）'),
          description: str('更新后的功能说明（可选）'),
          code: str('更新后的完整单文件 ESM JS 代码（可选）'),
        },
        required: ['id'],
        execute: async (args) => {
          if (!permitted()) return { ok: false, message: '模块心愿单仅限主人私聊使用。' }
          const found = store.findByIdOrScript(String(args.id || ''))
          if (!found) return { ok: false, message: `未找到心愿单条目：${args.id}` }
          try {
            const wish = store.update(found.id, {
              title: args.title !== undefined ? String(args.title) : undefined,
              description: args.description !== undefined ? String(args.description) : undefined,
              code: args.code !== undefined ? String(args.code) : undefined,
              proposedTurnKey: currentTurnKey(),
            })
            return {
              ok: true,
              message: `已更新心愿「${wish.title}」(${wish.id})，请等待主人再次确认后再写入。`,
              wish: summarizeWish(wish),
            }
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : '更新草案失败' }
          }
        },
      }),
      defineTool({
        name: 'wish_approve',
        description:
          '仅主人私聊：将已获主人明确同意的心愿草案正式写入 data/modules/<id>.js 并热加载。严禁在刚提出草案的同一轮调用，必须等主人在后续回复中明确表示同意后才能调用！',
        properties: {
          id: str('心愿单 ID（如 wish-a1b2c3）或脚本 ID'),
          owner_confirmed: bool('仅当主人已在独立回复中明确同意写入此脚本时传 true'),
        },
        required: ['id', 'owner_confirmed'],
        execute: async (args) => {
          if (!permitted()) return { ok: false, message: '模块心愿单仅限主人私聊使用。' }
          if (ctx.config.allowChatApprove === false) {
            return {
              ok: false,
              message:
                '当前配置已关闭私聊直接写入，请主人在控制台「模块心愿单」或发送 /wish approve 批准。',
            }
          }
          if (args.owner_confirmed !== true) {
            return {
              ok: false,
              message: '必须先获得主人明确同意（owner_confirmed=true）才能写入脚本。',
            }
          }
          const found = store.findByIdOrScript(String(args.id || ''))
          if (!found) return { ok: false, message: `未找到心愿单条目：${args.id}` }
          const turnKey = currentTurnKey()
          if (turnKey && found.proposedTurnKey && found.proposedTurnKey === turnKey) {
            return {
              ok: false,
              message:
                '不能在刚提交/修改草案的同一轮自动批准，请先向主人展示草案，等待主人下一条消息明确回复同意后再写入（或请主人直接发送 /wish approve）。',
            }
          }
          const res = await approveById(found.id)
          return res.ok
            ? {
                ok: true,
                message: res.message,
                wish: res.wish ? summarizeWish(res.wish) : undefined,
              }
            : {
                ok: false,
                message: res.message,
                wish: res.wish ? summarizeWish(res.wish) : undefined,
              }
        },
      }),
      defineTool({
        name: 'wish_reject',
        description: '仅主人私聊：当主人拒绝或取消某个模块心愿时，将其标记为已拒绝。',
        properties: {
          id: str('心愿单 ID（如 wish-a1b2c3）或脚本 ID'),
          reason: str('拒绝或取消原因（可选）'),
        },
        required: ['id'],
        execute: async (args) => {
          if (!permitted()) return { ok: false, message: '模块心愿单仅限主人私聊使用。' }
          const found = store.findByIdOrScript(String(args.id || ''))
          if (!found) return { ok: false, message: `未找到心愿单条目：${args.id}` }
          const wish = store.reject(found.id, String(args.reason || ''))
          return {
            ok: true,
            message: `已将心愿「${wish.title}」标记为已拒绝。`,
            wish: summarizeWish(wish),
          }
        },
      }),
    ]
  }, toolNames)

  return { store, approveById, validateWishScript }
}

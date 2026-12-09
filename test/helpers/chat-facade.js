import { createPluginScope } from '../../src/core/module/context/scope.ts'
import { createChatFacade } from '../../src/core/module/context/chat-facade.ts'

const BOT = {
  platform: 'qq',
  id: 'adapter-onebot',
  selfId: '20000002',
  status: 'online',
  supports: () => true,
}

export function hostCtx(core = {}, get) {
  const { local, http, ask, autotelicAuditOn, autotelicAudit, bots, ...rest } = core
  const bot = () => rest.hub?.bot?.() ?? BOT
  const audit = autotelicAudit || (autotelicAuditOn ? {} : undefined)
  const services = {
    ...(local ? { 'local-scripts': local } : {}),
    ...(audit ? { 'autotelic-audit': audit } : {}),
  }
  return {
    schema: { set() {} },
    scope: createPluginScope(new AbortController().signal),
    chat: createChatFacade({ ...rest, mutes: () => rest.mutes }),
    bots: bots ?? {
      get: (id, platform) => {
        const b = bot()
        return b.id === id && (!platform || b.platform === platform) ? b : undefined
      },
      list: () => [bot()],
    },
    turnFromOwner: (sessionId) => Boolean(rest.hub?.turnSendersAllOwner?.(sessionId)),
    ...(http ? { http } : {}),
    ...(ask ? { ask } : {}),
    get: (name) => services[name] ?? get?.(name) ?? null,
  }
}

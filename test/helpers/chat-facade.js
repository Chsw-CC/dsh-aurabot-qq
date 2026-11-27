import { createChatFacade } from '../../src/core/module/context/chat-facade.ts'

export function hostCtx(core = {}, get) {
  const { local, http, ask, autotelicAuditOn, autotelicAudit, ...rest } = core
  const audit = autotelicAudit || (autotelicAuditOn ? {} : undefined)
  const services = { ...(local ? { 'local-scripts': local } : {}), ...(audit ? { 'autotelic-audit': audit } : {}) }
  return {
    chat: createChatFacade(rest),
    turnFromOwner: (sessionId) => Boolean(rest.hub?.turnSendersAllOwner?.(sessionId)),
    ...(http ? { http } : {}),
    ...(ask ? { ask } : {}),
    get: (name) => services[name] ?? get?.(name) ?? null,
  }
}

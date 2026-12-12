export { OneBotBot, createOneBotV11Spec } from './qq/onebot-v11/src/index.ts'
export type { OneBotBotInit, OneBotCall, OneBotV11SpecOptions } from './qq/onebot-v11/src/index.ts'

export {
  QQOfficialBot,
  createQQOfficialBotSpec,
  QQ_OFFICIAL_DEFAULT_INTENTS,
  inboundOf as qqOfficialInboundOf,
} from './qq/qq-official/src/index.ts'
export type {
  QQOfficialBotInit,
  QQOfficialBotSpecOptions,
  QQOfficialMessageParams,
} from './qq/qq-official/src/index.ts'

export { AccessTokenProvider } from './qq/qq-official/src/common/access-token.ts'
export type { AccessTokenOptions } from './qq/qq-official/src/common/access-token.ts'
export { QQGateway, QQ_OP } from './qq/qq-official/src/common/gateway.ts'
export type {
  GatewaySocket,
  GatewaySocketFactory,
  QQGatewayOptions,
} from './qq/qq-official/src/common/gateway.ts'
export { QQOpenApi } from './qq/qq-official/src/common/openapi.ts'
export type { QQOpenApiOptions } from './qq/qq-official/src/common/openapi.ts'

export { satoriAdapter, inboundOf as satoriInboundOf } from './satori/src/index.ts'
export type { SatoriAdapterConfig } from './satori/src/index.ts'

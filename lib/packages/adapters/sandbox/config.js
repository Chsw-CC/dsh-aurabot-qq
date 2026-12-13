import { Schema } from "../../../src/core/config/shape/schema.js";
export const Config = Schema.object({
    token: Schema.string().role('secret').default('').description('访问令牌（留空则不校验）'),
    selfId: Schema.string().default('sandbox-bot').hidden(),
    selfName: Schema.string().default('沙盒机器人').description('机器人昵称'),
    autoConnect: Schema.boolean().default(true).description('自动用 Satori 适配器连上自己'),
});

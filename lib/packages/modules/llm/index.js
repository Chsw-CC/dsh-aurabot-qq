import { createLlmFacade } from "../../../src/core/llm/facade.js";
import { askModel } from "../../../src/core/llm/index.js";
import { listHostModels } from "../../../src/core/llm/catalog.js";
import { saveEffort, effortId } from "../../../src/core/config/chat-effort.js";
import { roomKey } from "../../../src/core/bot/room.js";
import { modelPreferences } from "./selection.js";
export const name = '模型服务';
export const botScoped = false;
export const usage = '选择聊天使用的模型和思考档位。生成、润色、改写和摘要会使用宿主提供的模型服务。';
export const description = '通过 DeepSeek Harness 提供生成、润色、改写和摘要';
export function apply(ctx) {
    ctx.provide('llm', createLlmFacade({
        config: {
            model: modelPreferences(ctx.dataDir('chat-models.json'), () => ctx.signal.aborted ? Promise.resolve([]) : listHostModels(ctx.harness), () => ctx.scope.isActive, (target, choice, effort) => {
                if (!effortId(effort))
                    throw Error('思考强度无效');
                saveEffort(ctx.root.config, roomKey(target), choice, effort, (next) => ctx.root.update((current) => ({ ...current, chatEfforts: next.chatEfforts })));
            }),
        },
        ask: (options) => askModel(ctx.harness, {
            cfg: ctx.root.config,
            ...options,
            signal: ctx.signal,
        }),
        log: ctx.logger,
    }));
}

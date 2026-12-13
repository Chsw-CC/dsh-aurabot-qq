import { fileURLToPath } from 'node:url';
import { readManifest } from "../src/core/module/manifest.js";
import { namedModuleDef } from "../src/core/module/loader.js";
import * as yunhu from "./adapters/yunhu/src/plugin.js";
import * as iirose from "./adapters/iirose/src/plugin.js";
import * as bilibili from "./adapters/bilibili/src/plugin.js";
import * as telegramPlugin from "./adapters/telegram/src/plugin.js";
import * as satoriPlugin from "./adapters/satori/src/plugin.js";
import * as outboundFilter from "./modules/outbound-filter/index.js";
import * as llm from "./modules/llm/index.js";
import * as httpService from "./modules/http/index.js";
import * as python from "./modules/python/index.js";
import * as biliService from "./modules/bilibili/index.js";
import * as ffmpeg from "./modules/ffmpeg/index.js";
import * as silk from "./modules/silk/index.js";
import * as browser from "./modules/browser/index.js";
import * as sqlite from "./modules/database-sqlite/index.js";
import * as subscriptions from "./modules/subscriptions/index.js";
import * as database from "./modules/database/index.js";
import * as logger from "./modules/logger/index.js";
import * as persona from "./modules/persona/index.js";
import * as chat from "./modules/chat/index.js";
import * as stickers from "./modules/stickers/index.js";
import * as gallery from "./modules/gallery/index.js";
import * as asr from "./modules/asr/index.js";
import * as voice from "./modules/voice/index.js";
import * as mood from "./modules/mood/index.js";
import * as memory from "./modules/memory/index.js";
import * as ownerCommands from "./modules/owner-commands/index.js";
import * as chatTools from "./modules/chat-tools/index.js";
import * as imagegen from "./modules/imagegen/index.js";
import * as purpose from "./modules/purpose/index.js";
import * as memeWiki from "./modules/meme-wiki/index.js";
import * as moduleWish from "./modules/module-wish/index.js";
import * as autotelic from "./modules/autotelic/index.js";
import * as song from "./modules/song/index.js";
import * as video from "./modules/video/index.js";
import * as gifToGrid from "./modules/gif-to-grid/index.js";
import * as imageRecovery from "./modules/image-recovery/index.js";
import * as sandbox from "./adapters/sandbox/index.js";
import * as official from "./adapters/qq/qq-official/src/plugin.js";
import * as oneBot from "./adapters/qq/onebot-v11/src/plugin.js";
import * as oneBotNotRainMeow from "./adapters/qq/onebot-notrainmeow/src/plugin.js";
const entries = [
    ['bilibili', biliService],
    ['logger', logger],
    ['database-sqlite', sqlite],
    ['database', database],
    ['subscriptions', subscriptions],
    ['http', httpService],
    ['browser', browser],
    ['ffmpeg', ffmpeg],
    ['python', python],
    ['silk', silk],
    ['outbound-filter', outboundFilter],
    ['llm', llm],
    ['persona', persona],
    ['chat', chat],
    ['stickers', stickers],
    ['gallery', gallery],
    ['voice', voice],
    ['asr', asr],
    ['mood', mood],
    ['memory', memory],
    ['chat-tools', chatTools],
    ['owner-commands', ownerCommands],
    ['imagegen', imagegen],
    ['purpose', purpose],
    ['meme-wiki', memeWiki],
    ['module-wish', moduleWish],
    ['autotelic', autotelic],
    ['song', song],
    ['video', video],
    ['gif-to-grid', gifToGrid],
    ['image-recovery', imageRecovery],
];
function builtinAdapter(folder, mod, id) {
    const packageDir = fileURLToPath(new URL('./adapters/' + folder + '/', import.meta.url));
    const { manifest, error } = readManifest(packageDir, { id });
    if (!manifest || error || manifest.kind !== 'adapter' || !manifest.platforms.length)
        throw new Error('内置适配器清单无效 ' + folder + ' ' + error);
    return {
        ...namedModuleDef(mod),
        id: manifest.id,
        packageDir,
        kind: manifest.kind,
        reusable: manifest.reusable,
        version: manifest.version,
        description: manifest.description,
        platforms: manifest.platforms,
        protocol: manifest.protocol,
        reloadOnConfig: manifest.reloadOnConfig,
        capabilities: manifest.capabilities,
    };
}
export const BUILTINS = [
    builtinAdapter('qq/onebot-v11', oneBot, oneBot.name),
    builtinAdapter('qq/onebot-notrainmeow', oneBotNotRainMeow, oneBotNotRainMeow.name),
    builtinAdapter('qq/qq-official', official, 'adapter-qq-official'),
    builtinAdapter('satori', satoriPlugin, 'adapter-satori'),
    builtinAdapter('yunhu', yunhu, yunhu.name),
    builtinAdapter('iirose', iirose, iirose.name),
    builtinAdapter('bilibili', bilibili, bilibili.name),
    builtinAdapter('telegram', telegramPlugin, 'shangxueink/adapter-telegram'),
    ...entries.map(([id, mod]) => {
        const def = namedModuleDef(mod);
        if (!def)
            throw new Error(`内置插件 ${id} 没有 apply`);
        const packageDir = fileURLToPath(new URL('./modules/' + id + '/', import.meta.url));
        const { manifest, error } = readManifest(packageDir, { id });
        if (!manifest || error || manifest.id !== id)
            throw new Error('内置包清单无效 ' + id + ' ' + error);
        return {
            ...def,
            id,
            packageDir,
            inject: def.inject ?? manifest.inject,
            version: manifest.version,
            platforms: manifest.platforms,
            capabilities: manifest.capabilities,
        };
    }),
    builtinAdapter('sandbox', sandbox, 'adapter-sandbox'),
];

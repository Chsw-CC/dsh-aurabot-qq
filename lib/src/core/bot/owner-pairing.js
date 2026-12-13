import { accountOwners } from "../config/owners.js";
import { randomBytes } from 'node:crypto';
import { allowNewOwnerChats } from "../../chat/inbound/filter/global-access.js";
export function createOwnerPairing(get, save) {
    const pending = new Map();
    const scope = (platform, bot, self) => JSON.stringify([platform, bot, self]);
    const bound = (platform, bot) => accountOwners(get(), platform, bot).some((row) => (row.role ?? 5) === 5);
    return {
        issue(platform, bot, self) {
            if (bound(platform, bot))
                throw Error('此机器人已绑定主人。请由主人在聊天中授权管理员。');
            for (const [key, entry] of pending)
                if (entry.expires <= Date.now())
                    pending.delete(key);
            const entry = {
                code: 'AB-' + randomBytes(10).toString('hex'),
                expires: Date.now() + 5 * 60_000,
            };
            pending.set(scope(platform, bot, self), entry);
            return entry;
        },
        redeem(platform, botId, self, userId, code) {
            const key = scope(platform, botId, self);
            const entry = pending.get(key);
            if (!entry ||
                entry.expires <= Date.now() ||
                entry.code !== code ||
                self === userId ||
                !userId)
                return false;
            const cfg = get();
            if (bound(platform, botId))
                return false;
            const owner = { platform, botId, userId, role: 5 };
            const owners = cfg.owners.filter((row) => !(row.platform === platform && row.botId === botId && row.userId === userId));
            save({
                ...cfg,
                owners: [...owners, owner],
                inboundAccess: allowNewOwnerChats(cfg.inboundAccess, [owner]),
            });
            pending.delete(key);
            return true;
        },
    };
}

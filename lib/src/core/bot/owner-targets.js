import { privateTarget, targetKey } from "../pipeline/target.js";
export function onlineOwnerTargets(owners, accounts) {
    const targets = new Map();
    for (const account of accounts) {
        if (account.status !== 'online' || !account.id || !account.selfId)
            continue;
        for (const owner of owners) {
            if (owner.platform !== account.platform || (owner.botId && owner.botId !== account.id))
                continue;
            const target = privateTarget(account.platform, account.id, owner.userId);
            targets.set(targetKey(target), target);
        }
    }
    return [...targets.values()];
}

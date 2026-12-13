import { createHash } from 'node:crypto';
const valid = /^[a-z0-9_]{1,32}$/;
const slug = (name) => name.toLowerCase().replace(/[-.]/g, '_');
export function commandShortcuts(commands) {
    const keys = new Map();
    const reserved = new Set();
    for (const command of commands) {
        const existing = [command.name, ...(command.aliases || [])].filter((name) => valid.test(name));
        for (const key of existing)
            reserved.add(key);
        if (existing.length)
            keys.set(command.name, existing[0]);
    }
    for (const command of [...commands].sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
        if (keys.has(command.name))
            continue;
        const candidates = [
            command.name,
            ...(command.aliases || []),
            command.module?.split('/').pop() || '',
        ].map(slug);
        let key = candidates.find((name) => valid.test(name) && !reserved.has(name));
        if (!key) {
            const stem = candidates.find((name) => valid.test(name)) || 'cmd';
            for (let i = 0; !key; i++) {
                const suffix = createHash('sha256')
                    .update(JSON.stringify([command.name, i]))
                    .digest('hex')
                    .slice(0, 8);
                const candidate = stem.slice(0, 23) + '_' + suffix;
                if (!reserved.has(candidate))
                    key = candidate;
            }
        }
        keys.set(command.name, key);
        reserved.add(key);
    }
    return new Map(commands.map(({ name }) => [keys.get(name), name]));
}

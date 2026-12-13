export function bindingKey(scope) {
    return JSON.stringify([scope.platform, scope.botId || '', scope.type || '', scope.id || '']);
}
export function boundPersona(cfg, target, senderId = target.type === 'private' ? target.id : '') {
    const bindings = cfg.persona?.bindings || [];
    const priority = (row) => (row.type === 'user' ? 2 : row.id ? 4 : 0) + (row.botId ? 1 : 0);
    let best;
    for (const row of bindings) {
        if (row.platform !== target.platform || (row.botId && row.botId !== target.botId))
            continue;
        if (row.type === 'user') {
            if (row.id !== senderId)
                continue;
        }
        else if (row.id && (row.type !== target.type || row.id !== target.id))
            continue;
        if (!best || priority(row) > priority(best))
            best = row;
    }
    return best?.persona || cfg.persona?.current || '';
}

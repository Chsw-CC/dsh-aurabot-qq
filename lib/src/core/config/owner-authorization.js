import { createHash } from 'node:crypto';
export function ownerScopeHash(cfg) {
    if (!cfg.owners?.length)
        return '';
    const scopes = cfg.owners
        .map(({ platform, botId, userId }) => JSON.stringify([platform, botId ?? null, userId]))
        .sort();
    return createHash('sha256').update(JSON.stringify(scopes)).digest('hex');
}
export function ownerAuthorizationRevision(cfg) {
    const binding = cfg.ownerAuthorization;
    return binding?.scopeHash &&
        binding.scopeHash === ownerScopeHash(cfg) &&
        typeof binding.revision === 'string' &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(binding.revision)
        ? binding.revision
        : '';
}

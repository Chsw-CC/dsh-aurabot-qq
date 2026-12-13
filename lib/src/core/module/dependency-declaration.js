export function dependencyEntries(deps = {}) {
    if (Array.isArray(deps))
        return deps.map((name) => [name, { required: true }]);
    const entries = new Map();
    for (const [name, meta] of Object.entries(deps)) {
        if ((name === 'required' || name === 'optional') && Array.isArray(meta)) {
            for (const service of meta)
                entries.set(service, { required: name === 'required' });
        }
        else
            entries.set(name, meta);
    }
    return [...entries];
}
export function validDependencies(value) {
    const names = (list) => Array.isArray(list) && list.every((name) => typeof name === 'string' && name.trim());
    if (Array.isArray(value))
        return names(value);
    if (!value || typeof value !== 'object')
        return false;
    return Object.entries(value).every(([key, item]) => key.trim() &&
        (((key === 'required' || key === 'optional') && names(item)) ||
            (item && typeof item.required === 'boolean')));
}

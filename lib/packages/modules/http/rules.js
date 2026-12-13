export function effectiveRule(rules, moduleId, instance) {
    const own = rules.find((row) => row.plugin === instance);
    if (own && !own.inherit)
        return own;
    return rules.find((row) => row.plugin === moduleId && !row.instanceOnly && !row.inherit);
}
export function discoverRule(rules, moduleId, instance, name) {
    const row = rules.find((item) => item.plugin === instance);
    if (row) {
        if (row.moduleId === moduleId && row.name === name)
            return rules;
        return rules.map((item) => (item === row ? { ...row, moduleId, name } : item));
    }
    return [
        ...rules,
        {
            plugin: instance,
            moduleId,
            name,
            proxy: '',
            enabled: false,
            instanceOnly: true,
            inherit: instance !== moduleId,
        },
    ];
}

export function alternativeConfigured(keys, values, savedFlags) {
    return (!!keys?.length &&
        keys.every((key) => {
            const value = values[key];
            return ((typeof value === 'string' && !!value.trim()) ||
                (value !== null && savedFlags?.[key + 'Set'] === true));
        }));
}

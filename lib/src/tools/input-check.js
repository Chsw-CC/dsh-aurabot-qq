export function toolInputError(value, schema, path = '参数') {
    const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (path === '参数' && type !== 'object')
        return '参数需要填写 JSON 对象。';
    if (!schema)
        return '';
    const types = [schema.type].flat().filter(Boolean);
    if (types.length &&
        !types.includes(type) &&
        !(types.includes('integer') && Number.isInteger(value)))
        return path + ' 的类型应为 ' + types.join(' 或 ');
    if (Array.isArray(schema.enum) &&
        !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value)))
        return path + ' 不在允许的选项中。';
    if (typeof value === 'number' &&
        (!Number.isFinite(value) || value < schema.minimum || value > schema.maximum))
        return path + ' 超出取值范围。';
    if (Array.isArray(value) && schema.items && !Array.isArray(schema.items)) {
        for (const [i, item] of value.entries()) {
            const error = toolInputError(item, schema.items, path + '[' + i + ']');
            if (error)
                return error;
        }
    }
    if (type === 'object') {
        for (const key of Array.isArray(schema.required) ? schema.required : []) {
            if (!Object.hasOwn(value, key))
                return path + ' 缺少必填字段 ' + key;
        }
        const props = schema.properties || {};
        for (const [key, item] of Object.entries(value)) {
            if (!Object.hasOwn(props, key) &&
                schema.additionalProperties === false &&
                !schema.patternProperties)
                return path + ' 包含未声明的字段 ' + key;
            const error = toolInputError(item, Object.hasOwn(props, key) ? props[key] : schema.additionalProperties, path + '.' + key);
            if (error)
                return error;
        }
    }
    return '';
}

export const AURA_TOOL_PREFIX = 'aura-tool-';
export function withAuraToolPrefix(name) {
    const clean = String(name || '').trim();
    if (!clean)
        return '';
    return clean.startsWith(AURA_TOOL_PREFIX) ? clean : AURA_TOOL_PREFIX + clean;
}
export function stripAuraToolPrefix(name) {
    const clean = String(name || '').trim();
    return clean.startsWith(AURA_TOOL_PREFIX) ? clean.slice(AURA_TOOL_PREFIX.length) : clean;
}
export function toolResultSchema(fields = {}) {
    return {
        type: 'object',
        additionalProperties: true,
        properties: {
            ok: { type: 'boolean', description: '是否执行成功' },
            message: { type: 'string', description: '结果说明或失败原因' },
            ...fields,
        },
    };
}
export function defineTool({ name, description, properties = {}, required = [], execute, render, slow, always, outputSchema, }) {
    const parameters = {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
    };
    const prefixedName = withAuraToolPrefix(name);
    return {
        name: prefixedName,
        ...(always ? { always: true } : {}),
        description,
        ...(slow ? { slow } : {}),
        parameters,
        output: {
            schema: outputSchema ?? toolResultSchema(),
            render: render ||
                ((_args, value) => {
                    const v = (value ?? {});
                    return [
                        {
                            type: 'text',
                            text: v.ok === false ? '✗ ' + (v.message || '没成功') : v.message || '✓',
                        },
                    ];
                }),
        },
        async execute(args, exec) {
            try {
                const r = await execute(args || {}, exec);
                return JSON.parse(JSON.stringify(r ?? { ok: true }));
            }
            catch (error) {
                return { ok: false, message: String(error instanceof Error ? error.message : error) };
            }
        },
    };
}
export const str = (description) => ({ type: 'string', description });
export const int = (description) => ({ type: 'integer', description });
export const bool = (description) => ({ type: 'boolean', description });

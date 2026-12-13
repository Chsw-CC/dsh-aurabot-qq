import { isSchema, Schema, schemaToField } from "../../config/shape/schema.js";
export class DynamicSchemas {
    entries = new Map();
    forPlugin(owner, onDispose) {
        const wrapper = Object.assign(function schemaFacade(...args) {
            return Schema(...args);
        }, Schema, {
            set: (name, provider) => {
                const previous = this.entries.get(name);
                if (previous && previous.owner !== owner)
                    throw Error('动态配置名称已被占用：' + name);
                if (previous) {
                    previous.provider = provider;
                    return;
                }
                const entry = { owner, provider };
                this.entries.set(name, entry);
                onDispose(() => {
                    if (this.entries.get(name) === entry)
                        this.entries.delete(name);
                });
            },
        });
        return wrapper;
    }
    async options(name, draft) {
        const entry = this.entries.get(name);
        if (!entry)
            throw Error('候选项来源未启用：' + name);
        const provider = entry.provider;
        const schema = isSchema(provider) ? provider : await provider(draft);
        const field = schemaToField(schema, '');
        if (field.type !== 'select' || !field.options)
            throw Error('候选项来源需要返回单选 Schema.union');
        return field.options;
    }
}

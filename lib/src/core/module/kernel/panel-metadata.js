import { readFileSync, realpathSync, statSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { isAbsolute, relative, sep } from 'node:path';
import { parse } from 'acorn';
import { isSchema, Schema, schemaToSettings } from "../../config/shape/schema.js";
const factories = new Set([
    'object',
    'array',
    'dict',
    'tuple',
    'union',
    'intersect',
    'const',
    'string',
    'number',
    'boolean',
    'natural',
    'percent',
    'date',
    'path',
    'dynamic',
    'bitset',
]);
const modifiers = new Set([
    'default',
    'role',
    'title',
    'description',
    'required',
    'min',
    'max',
    'step',
    'hidden',
    'disabled',
    'collapse',
    'experimental',
    'deprecated',
    'visibleWhen',
    'requiredUnless',
]);
function declarations(source) {
    const values = new Map();
    const exposed = new Map();
    const schemaNames = new Set();
    for (const statement of parse(source, { ecmaVersion: 'latest', sourceType: 'module' }).body) {
        if (statement.type === 'ImportDeclaration' &&
            ['aurabot', '@aurabot/plugin-api'].includes(String(statement.source.value))) {
            for (const spec of statement.specifiers)
                if (spec.type === 'ImportSpecifier' &&
                    spec.imported.type === 'Identifier' &&
                    spec.imported.name === 'Schema')
                    schemaNames.add(spec.local.name);
        }
        const exported = statement.type === 'ExportNamedDeclaration';
        if (exported)
            for (const spec of statement.specifiers)
                if (spec.exported.type === 'Identifier' && spec.local.type === 'Identifier')
                    exposed.set(spec.exported.name, statement.source ? '' : spec.local.name);
        const decl = exported ? statement.declaration : statement;
        if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const')
            continue;
        for (const { id, init } of decl.declarations) {
            if (id.type !== 'Identifier' || !init)
                continue;
            values.set(id.name, init);
            if (exported)
                exposed.set(id.name, id.name);
        }
    }
    let budget = 4096;
    function read(node, depth = 0) {
        if (--budget < 0 || depth > 48)
            throw Error('声明过大');
        const next = (child) => read(child, depth + 1);
        if (node.type === 'Literal' &&
            (node.value === null || ['string', 'number', 'boolean'].includes(typeof node.value)))
            return node.value;
        if (node.type === 'TemplateLiteral' && !node.expressions.length)
            return node.quasis[0].value.cooked;
        if (node.type === 'Identifier' && values.has(node.name))
            return next(values.get(node.name));
        if (node.type === 'UnaryExpression' &&
            node.operator === '-' &&
            node.argument.type === 'Literal' &&
            typeof node.argument.value === 'number')
            return -node.argument.value;
        if (node.type === 'ArrayExpression')
            return node.elements.map((element) => {
                if (!element || element.type === 'SpreadElement')
                    throw Error('非静态数组');
                return next(element);
            });
        if (node.type === 'ObjectExpression') {
            const result = {};
            for (const prop of node.properties) {
                if (prop.type !== 'Property' || prop.computed || prop.method || prop.kind !== 'init')
                    throw Error('非静态属性');
                const key = prop.key.type === 'Identifier'
                    ? prop.key.name
                    : prop.key.type === 'Literal'
                        ? String(prop.key.value)
                        : '';
                if (!key || ['__proto__', 'constructor', 'prototype'].includes(key))
                    throw Error('不支持的属性');
                result[key] = next(prop.value);
            }
            return result;
        }
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
            const { object, property, computed } = node.callee;
            if (computed || property.type !== 'Identifier' || object.type === 'Super')
                throw Error('非静态方法');
            const method = property.name;
            const factory = object.type === 'Identifier' && schemaNames.has(object.name);
            const target = factory ? Schema : next(object);
            if (factory ? factories.has(method) : isSchema(target) && modifiers.has(method))
                return target[method](...node.arguments.map((arg) => {
                    if (arg.type === 'SpreadElement')
                        throw Error('非静态参数');
                    return next(arg);
                }));
        }
        throw Error('非静态声明');
    }
    return {
        has: (name) => exposed.has(name),
        get(name) {
            const node = values.get(exposed.get(name) ?? '');
            if (!node)
                return;
            try {
                return read(node);
            }
            catch {
                return undefined;
            }
        },
    };
}
export function panelMetadata(source) {
    const def = { ...source.manifest, id: source.id };
    if (def.settings?.length && def.usage)
        return def;
    try {
        const file = realpathSync(String(source.file));
        const path = relative(realpathSync(source.dir), file);
        if (isAbsolute(path) || path.startsWith('..' + sep))
            return def;
        const stat = statSync(file);
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
            return def;
        const code = readFileSync(file, 'utf8');
        const data = declarations(file.endsWith('.ts') ? stripTypeScriptTypes(code) : code);
        for (const key of ['name', 'description', 'version', 'usage', 'panel']) {
            if (def[key] && key !== 'panel')
                continue;
            const value = data.get(key);
            if (typeof value === 'string')
                def[key] = value;
        }
        if (!def.configSections) {
            const sections = data.get('configSections');
            if (Array.isArray(sections))
                def.configSections = sections.filter((s) => typeof s?.title === 'string' &&
                    Array.isArray(s.fields) &&
                    s.fields.every((k) => typeof k === 'string'));
        }
        if (!def.settings?.length && (data.has('config') || data.has('Config'))) {
            const schema = data.get(data.has('config') ? 'config' : 'Config');
            if (isSchema(schema)) {
                def.config = schema;
                def.settings = schemaToSettings(schema);
            }
            else
                def.configUnavailable = true;
        }
    }
    catch {
    }
    return def;
}

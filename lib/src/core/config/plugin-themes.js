import { tokens } from "./themes.js";
export const themeParts = {
    sidebar: '.v2-nav',
    sidebarHeader: '.v2-nav>header',
    breadcrumb: '.ab-crumbs',
    card: '.ab-card',
    activeEntry: '.v2-item button[aria-current=page]',
    headerDecoration: '.v2-nav>header::after',
    breadcrumbDecoration: '.ab-crumbs::after',
};
const properties = new Set([
    'background',
    'background-image',
    'background-size',
    'background-position',
    'background-repeat',
    'border-color',
    'border-radius',
    'border-block-start',
    'border-block-end',
    'box-shadow',
    'color',
    'width',
    'height',
    'opacity',
]);
export function validStyles(styles) {
    return (styles &&
        typeof styles === 'object' &&
        Object.entries(styles).every(([part, rules]) => Object.hasOwn(themeParts, part) &&
            rules &&
            typeof rules === 'object' &&
            Object.entries(rules).every(([key, value]) => properties.has(key) &&
                typeof value === 'string' &&
                value.length <= 1024 &&
                /^[a-z0-9#().,% +/-]+$/i.test(value) &&
                [...value.matchAll(/([a-z-]+)\(/gi)].every((m) => [
                    'linear-gradient',
                    'radial-gradient',
                    'repeating-linear-gradient',
                    'repeating-radial-gradient',
                    'rgb',
                    'rgba',
                    'var',
                    'color-mix',
                ].includes(m[1])))));
}
const prefix = 'appearance-theme:';
export function validTheme(id, value) {
    const palette = (input, count) => typeof input === 'string' &&
        input.split(' ').length === count &&
        input.split(' ').every((color) => /^#[\da-f]{6}$/i.test(color));
    return (/^ext-[a-z0-9-]{1,80}$/.test(id) &&
        typeof value?.name === 'string' &&
        value.name.trim().length > 0 &&
        value.name.length <= 80 &&
        ['light', 'dark'].includes(value.mode) &&
        palette(value.colors, tokens.split(' ').length) &&
        palette(value.dots, 3) &&
        (value.styles === undefined || validStyles(value.styles)));
}
export function themeService(id, theme) {
    if (!validTheme(id, theme))
        throw Error('主题 ID 需要 ext- 前缀、20 个色值和 3 个预览色');
    return prefix + id;
}
export function registeredThemes(services) {
    const result = Object.create(null);
    for (const key of services?.names?.() || []) {
        if (!key.startsWith(prefix))
            continue;
        const id = key.slice(prefix.length), theme = services.get(key);
        if (validTheme(id, theme))
            result[id] = theme;
    }
    return result;
}

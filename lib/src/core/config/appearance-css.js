import { themeParts, validStyles } from "./plugin-themes.js";
import { themes, tokens } from "./themes.js";
export const followsMode = (scheme) => scheme === 'default' || scheme === 'mono';
export const schemeIds = [
    'default',
    'mono',
    ...Object.keys(themes).filter((id) => !id.startsWith('default-') && !id.startsWith('mono-')),
];
export function themeKey(scheme, dark) {
    const id = schemeIds.includes(scheme) ? scheme : 'default';
    return followsMode(id) ? id + (dark ? '-dark' : '-light') : id;
}
const cssName = (key) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
export function paletteCss([id, theme]) {
    const values = theme.colors.split(' ');
    const vars = tokens.split(' ').map((key, i) => '--' + cssName(key) + ':' + values[i]);
    const dark = theme.mode === 'dark';
    const rules = theme.styles && validStyles(theme.styles)
        ? Object.entries(theme.styles)
            .map(([part, props]) => {
            const selector = themeParts[part];
            const decor = selector.endsWith('::after')
                ? 'content:"";display:block;pointer-events:none;flex:none;'
                : '';
            return `.ab-root[data-scheme="${id}"] ${selector}{${decor}${Object.entries(props)
                .map(([k, v]) => k + ':' + v)
                .join(';')}}`;
        })
            .join('\n')
        : '';
    vars.push('color-scheme:' + theme.mode, '--hair-opacity:' + (dark ? '7%' : '8%'), '--hair2-opacity:' + (dark ? '13%' : '14%'), '--switch-on:var(' + (dark ? '--acc-fill' : '--ink') + ')');
    return '[data-scheme="' + id + '"]{' + vars.join(';') + '}' + rules;
}
export const appearanceCss = Object.entries(themes).map(paletteCss).join('\n');

import { themeParts, validStyles, type ThemeStyles } from './plugin-themes.ts'
import { themes, tokens } from './themes.ts'

export const followsMode = (scheme: string) => scheme === 'default' || scheme === 'mono'
export const schemeIds = ['default', 'mono', ...Object.keys(themes).filter(id => !id.startsWith('default-') && !id.startsWith('mono-'))]
export function themeKey(scheme: string, dark: boolean) {
  const id = schemeIds.includes(scheme) ? scheme : 'default'
  return followsMode(id) ? id + (dark ? '-dark' : '-light') : id
}
const cssName = (key: string) => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
export function paletteCss([id, theme]: [string, { colors: string; mode: string; styles?: ThemeStyles }]) {
  const values = theme.colors.split(' ')
  const vars = tokens.split(' ').map((key,i) => '--' + cssName(key) + ':' + values[i])
  const dark = theme.mode === 'dark'
  const rules = theme.styles && validStyles(theme.styles) ? Object.entries(theme.styles).map(([part, props]) => {
    const selector = themeParts[part as keyof typeof themeParts]
    const decor = selector.endsWith('::after') ? 'content:"";display:block;pointer-events:none;flex:none;' : ''
    return `.ab-root[data-scheme="${id}"] ${selector}{${decor}${Object.entries(props).map(([k,v]) => k + ':' + v).join(';')}}`
  }).join('\n') : ''
  return `[data-scheme="${id}"]{${vars.join(';')};color-scheme:${theme.mode};--hair:color-mix(in srgb,var(--ink) ${dark?7:8}%,transparent);--hair2:color-mix(in srgb,var(--ink) ${dark?13:14}%,transparent);--switch-on:var(${dark?'--acc-fill':'--ink'})}` + rules
}
export const appearanceCss = Object.entries(themes).map(paletteCss).join('\n') + `
[data-scheme]{--acc-soft:color-mix(in srgb,var(--acc) 16%,transparent)}
[data-scheme="default-light"][data-accent=rose]{--acc:#C8326B;--acc-fill:#C8326B;--acc-wash:#f9e6ed}
[data-scheme="default-dark"][data-accent=rose]{--acc:#F27BA5;--acc-fill:#F27BA5;--acc-wash:#39242e}
[data-scheme="default-light"][data-accent=mono]{--acc:#17201F;--acc-fill:#17201F;--acc-wash:#e7e8e6}
[data-scheme="default-dark"][data-accent=mono]{--acc:#F2F2F0;--acc-fill:#F2F2F0;--acc-wash:#363837}
.ab-root[data-scheme]{--ab-bg:var(--canvas);--ab-canvas:var(--canvas);--ab-card:var(--surface);--ab-card-2:var(--sunk);--ab-rail:var(--panel);--ab-ink:var(--ink);--ab-text:var(--ink);--ab-sub:var(--sub);--ab-dim:var(--dim);--ab-deep:var(--acc);--ab-sea:var(--acc);--ab-sky:var(--eye);--ab-foam:var(--acc-soft);--ab-foam-2:var(--acc-wash);--ab-accent-wash:var(--acc-wash);--ab-hair:var(--hair);--ab-hair-2:var(--hair2);--ab-line:var(--hair);--ab-line-2:var(--hair2);--ab-ok:var(--ok);--ab-warn:var(--warn);--ab-err:var(--err)}
`

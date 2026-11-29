import { pluginPageUrl } from '../../core/ui/page-url.ts'
import { h } from '../../core/ui/ui.ts'

const isHtml = (url: string) => !/\.(json|txt|md|xml|csv)(\?|$)/i.test(url)

/** 插件用 ctx.page() 注册的页面：默认 iframe 打开，非 HTML 的地址给「新窗口打开」。 */
export function PluginPageFrame({ page, appearance }: { page: { name: string; path: string; url: string }; appearance: { mode: string; palette: string } }) {
  const url = String(page.url || '')
  const frame = /^https?:\/\//i.test(url) || url.startsWith('/')
  return frame && isHtml(url)
      ? h('iframe', {
          src: page.path === '/sandbox' ? url.split('#')[0] + '#' + new URLSearchParams(appearance) : pluginPageUrl(url),
          title: page.name, className: page.path === '/sandbox' ? 'ab-sandbox-frame' : undefined,
          style: { display: 'block', boxSizing: 'border-box', width: '100%', height: page.path === '/sandbox' ? '100%' : 'calc(100dvh - 100px)', minHeight: page.path === '/sandbox' ? 0 : 320, border: '1px solid var(--ab-line)', borderRadius: 8, background: 'var(--ab-bg)' },
        })
      : h('div', { className: 'ab-note' }, h('a', { href: url && pluginPageUrl(url), target: '_blank', rel: 'noreferrer' }, url))
}

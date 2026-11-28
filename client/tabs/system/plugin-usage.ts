import { useMemo } from '../../core/ui/react.ts'
import { Card, h } from '../../core/ui/ui.ts'

const tags = new Set(['p', 'div', 'ul', 'ol', 'li', 'b', 'strong', 'em', 'i', 'code', 'pre', 'br', 'h3', 'h4', 'a', 'blockquote'])
const inline = line => line.split(/(`[^`]+`)/).map((part, i) => part.startsWith('`') && part.endsWith('`') ? h('code', { key: i }, part.slice(1, -1)) : part)

function content(source: string) {
  if (!/^\s*</.test(source)) {
    const nodes = []
    let items = []
    const flush = () => { if (items.length) nodes.push(h('ul', { key: nodes.length }, items)); items = [] }
    for (const line of source.split('\n')) {
      if (/^\s*[-*] /.test(line)) items.push(h('li', { key: items.length }, inline(line.replace(/^\s*[-*] /, ''))))
      else {
        flush()
        if (line.trim()) nodes.push(h(/^#{1,6} /.test(line) ? 'h4' : 'p', { key: nodes.length }, inline(line.replace(/^#{1,6} /, ''))))
      }
    }
    flush()
    return nodes
  }
  const template = document.createElement('template')
  template.innerHTML = source
  const render = (node, i) => {
    if (node.nodeType === 3) return node.textContent
    const tag = node.localName
    if (!tags.has(tag)) return null
    const children = Array.from(node.childNodes).map(render)
    if (tag === 'a') {
      try {
        const url = new URL(node.getAttribute('href'))
        if (['http:', 'https:'].includes(url.protocol)) return h('a', { key: i, href: url.href, target: '_blank', rel: 'noopener noreferrer' }, children)
      } catch {}
      return h('span', { key: i }, children)
    }
    return h(tag, { key: i }, tag === 'br' ? undefined : children)
  }
  return Array.from(template.content.childNodes).map(render)
}

export function PluginUsage({ usage }) {
  const body = useMemo(() => content(usage.slice(0, 40000)), [usage])
  return h(Card, { title: '使用说明' }, body)
}

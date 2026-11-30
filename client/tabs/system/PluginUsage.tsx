import React from '../../core/ui/react.ts'
import { useMemo } from '../../core/ui/react.ts'
import { Card } from '../../core/ui/ui.ts'

const tags = new Set([
  'p',
  'div',
  'ul',
  'ol',
  'li',
  'b',
  'strong',
  'em',
  'i',
  'code',
  'pre',
  'br',
  'h3',
  'h4',
  'a',
  'blockquote',
])
const inline = (line) =>
  line
    .split(/(`[^`]+`)/)
    .map((part, i) =>
      part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part,
    )

function content(source: string) {
  if (!/^\s*</.test(source)) {
    const nodes = []
    let items = []
    const flush = () => {
      if (items.length) nodes.push(<ul key={nodes.length}>{items}</ul>)
      items = []
    }
    for (const line of source.split('\n')) {
      if (/^\s*[-*] /.test(line))
        items.push(<li key={items.length}>{inline(line.replace(/^\s*[-*] /, ''))}</li>)
      else {
        flush()
        if (line.trim()) {
          const Block = /^#{1,6} /.test(line) ? 'h4' : 'p'
          nodes.push(<Block key={nodes.length}>{inline(line.replace(/^#{1,6} /, ''))}</Block>)
        }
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
        if (['http:', 'https:'].includes(url.protocol))
          return (
            <a key={i} href={url.href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          )
      } catch {}
      return <span key={i}>{children}</span>
    }
    const Element = tag
    return <Element key={i}>{tag === 'br' ? undefined : children}</Element>
  }
  return Array.from(template.content.childNodes).map(render)
}

export function PluginUsage({ usage }) {
  const body = useMemo(() => content(usage.slice(0, 40000)), [usage])
  return <Card title="使用说明">{body}</Card>
}

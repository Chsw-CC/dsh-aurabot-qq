import assert from 'node:assert/strict'
import { Script } from 'node:vm'
import { clientBundleText, injectExports } from './client-bundle.js'

function makeReact() {
  let hook = 0
  const state = []
  return {
    reset() { hook = 0 },
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    createContext: value => ({ value }),
    useContext: context => context.value,
    useLayoutEffect(fn) { fn() },
    useId: () => "test-id-" + hook++,
    Fragment: 'fragment',
    Component: class {},
    useState(initial) {
      const i = hook++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], (value) => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
    },
    useEffect(fn) { fn() },
    useRef: initial => ({ current: initial }),
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
  }
}

// ---- 加载 client.js，导出内部组件与常量；记录 fetch 与 localStorage ----
export function loadPanel(names) {
  const source = clientBundleText()
  const script = new Script(
    injectExports(source, '{ panelTest: { ' + names.join(', ') + ' } }'),
    { filename: 'dist/client.js' },
  )
  const store = new Map()
  const calls = []
  let fetchReply = { ok: true }
  const intervals = []
  const React = makeReact()
  const env = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    fetch: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null })
      return { json: async () => fetchReply }
    },
    document: { addEventListener() {}, removeEventListener() {} },
    window: { __ModuleLoader__: { load(value) { env.loader = value } } },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length },
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  }
  script.runInNewContext(env)
  assert.ok(env.loader, 'client.js 没有走 ModuleLoader.load')
  const { panelTest } = env.loader.factory(() => React)
  // 展开函数组件：h(Card,…) 这类节点 type 是函数，要真调用一次才能拿到渲染结果。
  // React 语义：children 既在 rest 参数里、也在 props.children 里——组件一律从 props 解构
  // children，所以调用时要把 kids 合并进 props。照树的先序连续调用（hook 序号保持连续，
  // 与真实单次渲染 pass 一致）。
  const expand = (node, depth = 0) => {
    if (node == null || typeof node !== 'object' || depth > 32) return node
    if (Array.isArray(node)) return node.map((n) => expand(n, depth))
    if (typeof node.type === 'function') {
      const kids = [].concat(node.children ?? []).filter((c) => c !== undefined)
      const merged = Object.assign({}, node.props, kids.length || !node.props.children ? { children: kids.length ? kids : node.props.children } : {})
      return expand(node.type(merged), depth + 1)
    }
    return { type: node.type, props: node.props, children: expand(node.children, depth) }
  }
  // 每次渲染：hook 归零、复用 state、清空当次请求记录。
  // 返回 raw（未展开，找 Switch/Btn 这类交互组件用）和 tree（展开后，做文本断言用）。
  const render = (comp, props, children) => {
    React.reset()
    calls.length = 0
    const merged = children !== undefined ? Object.assign({}, props, { children }) : props
    const raw = panelTest[comp](merged)
    return { raw, tree: expand(raw) }
  }
  return { panelTest, React, render, calls, store, intervals, env, setReply: (r) => { fetchReply = r } }
}

// ---- 树工具 ----
export const find = (node, pred) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const n of node) { const hit = find(n, pred); if (hit) return hit } return null }
  if (pred(node)) return node
  return find(node.children, pred)
}
export const findAll = (node, pred, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) findAll(n, pred, out); return out }
  if (pred(node)) out.push(node)
  findAll(node.children, pred, out)
  return out
}
export const text = (node) => (node == null || node === false || node === true ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join('') : text(node.children))

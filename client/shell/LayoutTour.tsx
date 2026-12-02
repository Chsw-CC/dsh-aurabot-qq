import React, { useRef, useState } from '../core/ui/react.ts'
import { Btn } from '../core/ui/ui.ts'
import styles from './layout-tour.css'

const steps = [
  { id: 'navigation', title: '展开与收起导航', desktop: '点击左上角的机器人图标，可以收起侧边栏。再点一次即可展开。', mobile: '点左上角的菜单按钮打开导航。在菜单中点机器人图标，就能回到当前页面。' },
  { id: 'entries', title: '插件和页面入口', desktop: '工作台里可以打开沙盒和日志等页面。下方的设置按平台、服务和插件分组，展开分组即可选择。', mobile: '打开菜单后，上方是常用页面，下方是分组的插件设置。轻点入口就会回到内容页。' },
  { id: 'global', title: '全局设置', desktop: '工作台里的「全局设置」管理整个机器人的共用选项。', mobile: '菜单工作台里的「全局设置」管理机器人的共用选项。' },
  { id: 'footer', title: '面板设置', desktop: '左下角可以更换控制台外观，也可以从「关于」重新打开这份导览。', mobile: '菜单底部可以更换外观，也可以从「关于」重新打开导览。' },
  { id: 'content', title: '查看和修改配置', desktop: '选中入口后，右侧显示对应页面。修改配置后，点击保存条里的「保存设置」。', mobile: '选中入口后，配置面板占满内容区。修改后点「保存设置」，需要切换页面时再打开菜单。' },
] as const

export const tourSection = (step: number) => steps[step].id

export function LayoutTour({ step, setStep, close, connect }) {
  const dialog = useRef(null)
  const card = useRef(null)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:640px)').matches)
  const [position, setPosition] = useState(null)
  const current = steps[step]
  React.useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    const media = matchMedia('(max-width:640px)')
    const change = () => setMobile(media.matches)
    media.addEventListener('change', change)
    return () => { media.removeEventListener('change', change); element.close() }
  }, [])

  React.useLayoutEffect(() => {
    const root = dialog.current.closest('.ab-root')
    const selectors = {
      navigation: mobile ? '.v2-launch' : '.v2-nav header button',
      entries: '.v2-nav [data-region="workbench"]',
      global: '.v2-nav [data-tab="global"]',
      footer: '.v2-foot-actions',
      content: '.ab-content',
    }
    let target = root.querySelector(selectors[current.id])
    if (!target?.getClientRects().length && current.id === 'global') target = root.querySelector(selectors.entries)
    const scroll = target?.closest('.v2-nav-scroll')
    if (scroll && target) {
      const r = target.getBoundingClientRect(), s = scroll.getBoundingClientRect()
      if (r.top < s.top || r.bottom > s.bottom) scroll.scrollTop += r.top - s.top
    }
    function measure() {
      const w = dialog.current.clientWidth, h = dialog.current.clientHeight
      const bounds = target?.getBoundingClientRect()
      const left = Math.max(4, Math.min(w - 8, (bounds?.left ?? 8) - 3))
      const top = Math.max(4, Math.min(h - 8, (bounds?.top ?? 8) - 3))
      const right = Math.max(left + 1, Math.min(w - 4, (bounds?.right ?? 48) + 3))
      const bottom = Math.max(top + 1, Math.min(h - 4, (bounds?.bottom ?? 48) + 3, current.id === 'content' ? top + h * 0.35 : h))
      const cw = card.current.offsetWidth, ch = card.current.offsetHeight
      const beside = !mobile && w - right >= cw + 24
      const x = beside ? right + 12 : Math.max(10, Math.min(w - cw - 10, left))
      const y = beside ? top : bottom + ch + 22 <= h ? bottom + 12 : top - ch - 12
      setPosition({ box: { left, top, width: right - left, height: bottom - top }, card: { left: x, top: Math.max(10, Math.min(h - ch - 10, y)) } })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(card.current)
    if (target) observer.observe(target)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [current, mobile])

  const last = step === steps.length - 1
  return <dialog ref={dialog} className="ab-layout-tour" aria-labelledby="ab-tour-title"
    onCancel={e => { e.preventDefault(); close() }}>
    <style>{styles}</style>
    <div className="ab-tour-highlight" aria-hidden="true" style={position?.box} />
    <section ref={card} className="ab-tour-card" style={position?.card}>
      <header><span>控制台导览 · {step + 1} / {steps.length}</span><Btn kind="ghost" small onClick={close}>跳过导览</Btn></header>
      <div aria-live="polite" aria-atomic="true"><h2 id="ab-tour-title">{current.title}</h2><p>{mobile ? current.mobile : current.desktop}</p></div>
      <footer>{step > 0 && <Btn onClick={() => setStep(step - 1)}>上一步</Btn>}
        <Btn kind="primary" onClick={last ? connect : () => setStep(step + 1)}>{last ? '接入机器人' : '下一步'}</Btn>
      </footer>
    </section>
  </dialog>
}

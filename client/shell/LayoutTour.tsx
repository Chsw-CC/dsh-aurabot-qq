import React, { useRef, useState } from '../core/ui/react.ts'
import { Btn } from '../core/ui/ui.ts'
import styles from './layout-tour.css'

const steps = [
  {
    id: 'navigation',
    title: '展开与收起侧边栏',
    desktop: '点左上角图标右侧的侧边栏按钮，可以收起或展开左侧导航，也可以按 Ctrl \\ 快速切换。',
    mobile: '点左上角的菜单按钮打开导航。在菜单中点机器人图标，就能回到当前页面。',
  },
  {
    id: 'entries',
    title: '插件和页面入口',
    desktop:
      '工作台里可以打开沙盒和日志等页面。下方的设置按平台、服务和插件分组，展开分组即可选择。',
    mobile: '打开菜单后，上方是常用页面，下方是分组的插件设置。轻点入口就会回到内容页。',
  },
  {
    id: 'global',
    title: '全局设置',
    desktop: '工作台里的「全局设置」管理整个机器人的共用选项。',
    mobile: '菜单工作台里的「全局设置」管理机器人的共用选项。',
  },
  {
    id: 'footer',
    title: '面板设置',
    desktop: '左下角可以更换控制台外观，也可以从「关于」重新打开这份导览。',
    mobile: '菜单底部可以更换外观，也可以从「关于」重新打开导览。',
  },
  {
    id: 'content',
    title: '查看和修改配置',
    desktop: '这里可以设置机器人对你的称呼。修改后，页面顶部会出现「保存设置」和「撤销」。',
    mobile: '轻点输入框可以修改机器人对你的称呼。有改动时，页面顶部会出现「保存设置」和「撤销」。',
  },
] as const

export const tourSection = (step: number) => steps[step].id

function spotlightClip({ left, top, width, height }) {
  const right = left + width,
    bottom = top + height
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0,
    ${left}px ${top}px, ${left}px ${bottom}px, ${right}px ${bottom}px, ${right}px ${top}px, ${left}px ${top}px)`
}

export function LayoutTour({ step, page, dirty, setStep, close, connect }) {
  const dialog = useRef(null)
  const card = useRef(null)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:640px)').matches)
  const [position, setPosition] = useState(null)
  const current = steps[step]
  const [showActions, setShowActions] = useState(false)
  const saving = current.id === 'content' && dirty && showActions
  React.useEffect(() => {
    if (!dirty || current.id !== 'content') setShowActions(false)
  }, [current, dirty])
  React.useLayoutEffect(() => {
    card.current.focus({ preventScroll: true })
    const media = matchMedia('(max-width:640px)')
    const change = () => setMobile(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  React.useLayoutEffect(() => {
    const root = dialog.current.closest('.ab-root')
    const escape = (event) => {
      if (event.key === 'Escape' && !document.querySelector('dialog:modal')) close()
    }
    document.addEventListener('keydown', escape)
    const selectors = {
      navigation: mobile ? '.v2-nav header button' : '.v2-nav .v2-sidebar-toggle',
      entries: '.v2-nav [data-region="workbench"]',
      global: '.v2-nav [data-tab="global"]',
      footer: '.v2-foot-actions',
      content: saving ? '.ab-savebar' : '.ab-tour-setting',
    }
    let target: HTMLElement
    const allowed = (node: Element) => card.current.contains(node) || target?.contains(node)
    function restrict(event) {
      if (document.querySelector('dialog:modal') || allowed(event.target)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type === 'focusin') card.current.focus({ preventScroll: true })
    }
    const guarded = ['pointerdown', 'pointerup', 'click', 'auxclick', 'contextmenu', 'focusin']
    for (const type of guarded) document.addEventListener(type, restrict, true)
    function cycleFocus(event: KeyboardEvent) {
      if (event.key !== 'Tab' || document.querySelector('dialog:modal')) return
      const controls = Array.from(
        root.querySelectorAll(
          'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex="0"]',
        ),
      ).filter(
        (node: HTMLElement) => allowed(node) && node.getClientRects().length,
      ) as HTMLElement[]
      if (!controls.length) return
      const index = controls.indexOf(document.activeElement as HTMLElement)
      const next = event.shiftKey
        ? index <= 0
          ? controls.length - 1
          : index - 1
        : (index + 1) % controls.length
      event.preventDefault()
      controls[next].focus()
    }
    document.addEventListener('keydown', cycleFocus, true)
    function locate() {
      const drawerClosed = mobile && !root.querySelector('.v2-drawer[open]')
      const selector =
        drawerClosed && current.id !== 'content' ? '.v2-launch' : selectors[current.id]
      const next = root.querySelector(selector)
      if (next === target) {
        measure()
        return
      }
      if (target) observer.unobserve(target)
      target = next
      if (target) {
        target.scrollIntoView({
          block: current.id === 'content' ? 'center' : 'nearest',
          inline: 'nearest',
          behavior: 'instant',
        })
        observer.observe(target)
      }
      measure()
    }
    let rafId = 0
    let trackUntil = 0
    function trackAnimation(durationMs = 360) {
      trackUntil = Math.max(trackUntil, performance.now() + durationMs)
      if (rafId) return
      const tick = () => {
        rafId = 0
        locate()
        if (performance.now() < trackUntil) rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)
    }
    function measure() {
      const w = dialog.current.clientWidth,
        h = dialog.current.clientHeight
      const bounds = target?.getBoundingClientRect()
      if (!bounds?.width || !bounds.height) return
      const left = Math.max(4, Math.min(w - 8, (bounds?.left ?? 8) - 3))
      const top = Math.max(4, Math.min(h - 8, (bounds?.top ?? 8) - 3))
      const right = Math.max(left + 1, Math.min(w - 4, (bounds?.right ?? 48) + 3))
      const bottom = Math.max(
        top + 1,
        Math.min(h - 4, (bounds?.bottom ?? 48) + 3, current.id === 'content' ? top + h * 0.35 : h),
      )
      const cw = card.current.offsetWidth,
        ch = card.current.offsetHeight
      const beside = !mobile && w - right >= cw + 24
      const x = beside ? right + 12 : Math.max(10, Math.min(w - cw - 10, left))
      const y = beside ? top : bottom + ch + 22 <= h ? bottom + 12 : top - ch - 12
      setPosition({
        box: { left, top, width: right - left, height: bottom - top },
        card: { left: x, top: Math.max(10, Math.min(h - ch - 10, y)) },
      })
    }
    const wrap = root.querySelector('.ab-wrap')
    const nav = root.querySelector('.v2-nav')
    const observer = new ResizeObserver(measure)
    observer.observe(card.current)
    if (nav) observer.observe(nav)
    if (wrap) observer.observe(wrap)
    const changes = new MutationObserver(() => {
      locate()
      trackAnimation(360)
    })
    if (wrap) {
      changes.observe(wrap, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open', 'data-collapsed'],
      })
    }
    const onTransition = () => trackAnimation(320)
    const onTargetClick = (event: Event) => {
      if (target && target.contains(event.target as Node)) trackAnimation(380)
    }
    wrap?.addEventListener('transitionrun', onTransition)
    wrap?.addEventListener('transitionstart', onTransition)
    wrap?.addEventListener('transitionend', measure)
    document.addEventListener('click', onTargetClick, true)
    locate()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      for (const type of guarded) document.removeEventListener(type, restrict, true)
      document.removeEventListener('keydown', cycleFocus, true)
      document.removeEventListener('click', onTargetClick, true)
      wrap?.removeEventListener('transitionrun', onTransition)
      wrap?.removeEventListener('transitionstart', onTransition)
      wrap?.removeEventListener('transitionend', measure)
      changes.disconnect()
      document.removeEventListener('keydown', escape)
      observer.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [current, mobile, page, saving])

  const last = step === steps.length - 1
  return (
    <dialog ref={dialog} open className="ab-layout-tour" aria-labelledby="ab-tour-title">
      <style>{styles}</style>
      <div
        className="ab-tour-mask"
        aria-hidden="true"
        style={
          position && {
            clipPath: spotlightClip(position.box),
          }
        }
      />
      <div className="ab-tour-highlight" aria-hidden="true" style={position?.box} />
      <section ref={card} tabIndex={-1} className="ab-tour-card" style={position?.card}>
        <header>
          <span>
            控制台导览 · {step + 1} / {steps.length}
          </span>
          <Btn kind="ghost" small onClick={close}>
            跳过导览
          </Btn>
        </header>
        <div aria-live="polite" aria-atomic="true">
          <h2 id="ab-tour-title">{current.title}</h2>
          <p>{mobile ? current.mobile : current.desktop}</p>
        </div>
        <footer>
          {step > 0 && <Btn onClick={() => setStep(step - 1)}>上一步</Btn>}
          {last && dirty && (
            <Btn onClick={() => setShowActions(!saving)}>
              {saving ? '返回编辑' : '查看保存操作'}
            </Btn>
          )}
          <Btn kind="primary" onClick={last ? connect : () => setStep(step + 1)}>
            {last ? '前往平台机器人' : '下一步'}
          </Btn>
        </footer>
      </section>
    </dialog>
  )
}

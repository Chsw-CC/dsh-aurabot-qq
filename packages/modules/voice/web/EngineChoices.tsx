import React, { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { PinIcon } from '../../../../client/core/ui/icons.ts'
import { cx, usePersisted } from '../../../../client/core/ui/ui.ts'

export function VoiceEngineChoices({ options, value, active, onChange, toast }) {
  const [pinned, setPinned] = usePersisted('voice.pinnedEngines', [])
  const [more, setMore] = useState(false)
  const raw = Array.isArray(pinned) ? pinned : []
  // 自动置顶看「已保存」的接口，不跟当前草稿选择走。
  const current = String(active || '')
  const validRaw = raw.filter((id) => options.some((o) => o.value === id))
  // 保存后，正在使用的接口永远排第一；它也算一个置顶。超过 4 个时从末尾淘汰。
  const activePins = (
    current && options.some((o) => o.value === current)
      ? [current, ...validRaw.filter((id) => id !== current)]
      : validRaw
  ).slice(0, 4)
  const activeKey = activePins.join('|')
  const rawKey = validRaw.join('|')
  useEffect(() => {
    if (activeKey !== rawKey) setPinned(activePins)
  }, [activeKey, rawKey])
  const ordered = [
    ...activePins
      .map((id) => options.find((o) => o.value === id))
      .filter(Boolean),
    ...options.filter((o) => !activePins.includes(o.value)),
  ]
  // 当前接口已经由 activePins 保证在第一张；折叠时固定显示前 4 张 + 更多卡片。
  const visible = more ? ordered : ordered.slice(0, 4)
  const togglePin = (id) => {
    if (id === current) {
      if (toast) toast('正在使用的接口默认置顶')
      return
    }
    if (activePins.includes(id)) {
      setPinned(activePins.filter((x) => x !== id))
      return
    }
    // 新置顶插到当前接口之后；超过 4 个就淘汰原来的末尾。
    const next = (
      current
        ? [current, id, ...activePins.filter((x) => x !== current)]
        : [id, ...activePins]
    ).slice(0, 4)
    setPinned(next)
  }
  return (
    <div>
      <div className="ab-choices" role="radiogroup">
        {[
          ...visible.map((o) => {
            const on = o.value === value
            const pinnedNow = activePins.includes(o.value)
            return (
              <div
                key={o.value}
                role="radio"
                aria-checked={on}
                tabIndex={0}
                className={cx('ab-choice', on && 'on')}
                onClick={() => onChange(o.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onChange(o.value)
                  }
                }}
              >
                <b>
                  {o.icon || null}
                  {o.label}
                </b>
                {o.desc ? <small>{o.desc}</small> : null}
                <span
                  className={cx('ab-choice-pin', pinnedNow && 'on')}
                  role="button"
                  tabIndex={0}
                  title={pinnedNow ? '取消置顶' : '置顶这个接口'}
                  aria-label={(pinnedNow ? '取消置顶 ' : '置顶 ') + o.label}
                  aria-pressed={pinnedNow}
                  onClick={(e) => {
                    e.stopPropagation()
                    togglePin(o.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    e.stopPropagation()
                    togglePin(o.value)
                  }}
                >
                  <PinIcon filled={pinnedNow} />
                </span>
              </div>
            )
          }),
        ]}
      </div>
      <div className="ab-provider-footer">
        <span className="ab-muted ab-small">
          常用的声音来源可以置顶，最多四个。
        </span>
        <button
          type="button"
          className="ab-btn sm"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          {more
            ? '收起'
            : '更多接口（' + (options.length - visible.length) + '）'}
        </button>
      </div>
    </div>
  )
}

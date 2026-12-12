import React from './react.ts'
import { useEffect, useRef, useState } from './react.ts'

export function BrandMark({ size = 30, interactive = false }) {
  const face = useRef(null),
    taps = useRef(0),
    lastTap = useRef(0)
  const [stars, setStars] = useState(false)
  useEffect(() => {
    if (!stars) return
    const timer = setTimeout(() => setStars(false), 1500)
    return () => clearTimeout(timer)
  }, [stars])
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0,
      timer,
      x = 0,
      y = 0
    let centerX = 0,
      centerY = 0,
      hasRect = false
    const measure = () => {
      const el = face.current
      if (!el) return
      const b = el.getBoundingClientRect()
      centerX = b.left + b.width / 2
      centerY = b.top + b.height / 2
      hasRect = true
    }
    const center = () => {
      face.current?.style.removeProperty('--x')
      face.current?.style.removeProperty('--y')
    }
    const reduced = () =>
      media.matches || Boolean(face.current?.closest('.ab-root[data-reduced-motion]'))
    const track = (e) => {
      if (reduced()) return
      x = e.clientX
      y = e.clientY
      clearTimeout(timer)
      timer = setTimeout(center, 3000)
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const el = face.current
        if (!el) return
        if (!hasRect) measure()
        const dx = x - centerX,
          dy = y - centerY
        const scale = 8 / Math.max(100, Math.hypot(dx, dy))
        el.style.setProperty('--x', dx * scale + 'px')
        el.style.setProperty('--y', dy * scale + 'px')
      })
    }
    const invalidate = () => {
      hasRect = false
    }
    window.addEventListener('pointermove', track, { passive: true })
    window.addEventListener('resize', invalidate, { passive: true })
    window.addEventListener('scroll', invalidate, { passive: true, capture: true })
    media.addEventListener('change', center)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('resize', invalidate)
      window.removeEventListener('scroll', invalidate, true)
      media.removeEventListener('change', center)
    }
  }, [])
  const tap = () => {
    const now = Date.now()
    taps.current = now - lastTap.current < 650 ? taps.current + 1 : 1
    lastTap.current = now
    if (taps.current === 5) {
      setStars(true)
      taps.current = 0
    }
  }
  const eyes = (
    <g className="ab-avatar-gaze">
      <g className="ab-avatar-lids">
        <rect x="78.8" y="75" width="16" height="30.2" rx="8" />
        <rect x="113" y="88.8" width="14.1" height="24.7" rx="7" />
      </g>
      <path
        className="ab-avatar-smile"
        d="M79 93q8-11 16 0m18 11q7-10 14 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <g className="ab-avatar-star-eyes">
        <path d="m86.8 76 3 10 6.8 4.1-6.8 4-3 10-3-10-6.8-4 6.8-4.1Z M120 89l2.7 8.4 5.7 3.6-5.7 3.5-2.7 8.5-2.6-8.5-5.8-3.5 5.8-3.6Z" />
      </g>
    </g>
  )
  const logo = (
    <svg viewBox="12 12 176 176" aria-hidden="true" focusable="false">
      <g fill="#141e69">
        <path
          className="ab-avatar-body"
          d="M94.8 167.7C103.2 157.4 102.6 146.1 89.4 140.3C79.6 136 63 136.1 51.3 128.6C39.1 120.7 36.5 109.8 40.5 94.1C48.7 63.4 77.1 33.9 108.3 31.9C133.1 30.1 151.5 44.3 157.3 67.7C158.9 74.2 158.8 79.5 154.9 80.9C151 82.4 148.2 79.9 147.5 76C142.3 52.4 128.1 42.2 108.5 43.7C84.9 45.3 60.8 67.8 50.9 90.5C44.3 106.2 49.1 117.2 66.3 123.1C78.1 127.4 94.3 127.8 104.1 135.8C117 146.4 109.7 162.4 94.8 167.7Z"
        />
        <path
          className="ab-avatar-bubble"
          d="M148.7 91.2C148.8 84 157.6 83.7 158 90.7C159 111.5 146.4 135.9 120.7 137.5C114.6 138 113.1 134.9 118.5 133.3C139 127.9 148.2 111.2 148.7 91.2Z"
        />
        <g className="ab-avatar-ring">
          <path d="M37.4 103.4C21.5 113.6 25.2 121.1 46.3 126.9C19.6 124.4 15.1 112.6 37.4 103.4ZM87.2 126.1C111.1 124.6 144 115.8 162.2 105.6C176 98 177.6 91.2 162.7 86C181.5 87.3 184.3 96.7 167.6 106.5C147.1 118.1 111 126.6 87.2 126.1Z" />
        </g>
        <path
          className="ab-avatar-star"
          d="M168.8 68.1C169.7 73.4 171.5 75.2 176.3 76.2C171.6 77 169.6 79.2 168.8 84.4C168 79.1 166.1 77.1 161.4 76.2C166.2 75.1 168 73.2 168.8 68.1Z"
        />
        {eyes}
      </g>
    </svg>
  )
  if (!interactive) {
    return (
      <svg
        ref={face}
        className="ab-nav-eyes"
        width={size}
        height={size}
        viewBox="50 48 108 90"
        aria-hidden="true"
        focusable="false"
      >
        {eyes}
      </svg>
    )
  }
  return (
    <button
      ref={face}
      className="ab-orbit-avatar"
      style={{ width: size, height: size }}
      data-stars={stars || undefined}
      type="button"
      onClick={tap}
      aria-label="灵境以太头像"
    >
      {logo}
    </button>
  )
}

export function LivingEyes({ size = 34, mood = '' }: { size?: number; mood?: string }) {
  const root = useRef(null)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const quiet = () =>
      media.matches ||
      document.visibilityState === 'hidden' ||
      Boolean(el.closest('.ab-root[data-reduced-motion]'))
    let frame = 0,
      x = 0,
      y = 0,
      lastMove = 0,
      blinkTimer,
      glanceTimer,
      backTimer,
      clearTimer,
      centerTimer
    let centerX = 0,
      centerY = 0,
      hasRect = false
    const measure = () => {
      const b = el.getBoundingClientRect()
      centerX = b.left + b.width / 2
      centerY = b.top + b.height / 2
      hasRect = true
    }
    const look = (ox: number, oy: number) => {
      el.style.setProperty('--x', ox.toFixed(2) + 'px')
      el.style.setProperty('--y', oy.toFixed(2) + 'px')
    }
    const center = () => {
      el.style.removeProperty('--x')
      el.style.removeProperty('--y')
    }
    const track = (e: PointerEvent) => {
      if (quiet() || el.dataset.mood === 'sleep') return
      x = e.clientX
      y = e.clientY
      lastMove = Date.now()
      el.removeAttribute('data-glance')
      clearTimeout(centerTimer)
      centerTimer = setTimeout(center, 2600)
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!hasRect) measure()
        const dx = x - centerX,
          dy = y - centerY,
          dist = Math.hypot(dx, dy) || 1

        const k = (Math.min(1, dist / 240) * 3.4) / dist
        look(dx * k, dy * k * 0.8)
      })
    }
    const blink = () => {
      clearTimeout(blinkTimer)
      blinkTimer = setTimeout(
        () => {
          if (!quiet() && el.dataset.mood !== 'sleep') {
            el.removeAttribute('data-blink')
            requestAnimationFrame(() => {
              el.setAttribute('data-blink', Math.random() < 0.22 ? 'double' : '')
              clearTimeout(clearTimer)
              clearTimer = setTimeout(() => el.removeAttribute('data-blink'), 520)
            })
          }
          blink()
        },
        2400 + Math.random() * 4200,
      )
    }

    const glance = () => {
      clearTimeout(glanceTimer)
      glanceTimer = setTimeout(
        () => {
          if (!quiet() && el.dataset.mood !== 'sleep' && Date.now() - lastMove > 4000) {
            const spots = [
              [-3, -0.6],
              [3, -0.4],
              [-2.4, 1.8],
              [2.6, 1.6],
              [0, -2.4],
              [-3.2, 0.6],
            ]
            const [ox, oy] = spots[Math.floor(Math.random() * spots.length)]
            el.setAttribute('data-glance', '')
            look(ox, oy)
            clearTimeout(backTimer)
            backTimer = setTimeout(
              () => {
                center()
                setTimeout(() => el.removeAttribute('data-glance'), 600)
              },
              900 + Math.random() * 700,
            )
          }
          glance()
        },
        6000 + Math.random() * 6000,
      )
    }
    const invalidate = () => {
      hasRect = false
    }
    window.addEventListener('pointermove', track, { passive: true })
    window.addEventListener('resize', invalidate, { passive: true })
    window.addEventListener('scroll', invalidate, { passive: true, capture: true })
    media.addEventListener('change', center)
    blink()
    glance()
    return () => {
      cancelAnimationFrame(frame)
      for (const t of [blinkTimer, glanceTimer, backTimer, clearTimer, centerTimer]) clearTimeout(t)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('resize', invalidate)
      window.removeEventListener('scroll', invalidate, true)
      media.removeEventListener('change', center)
    }
  }, [])
  return (
    <svg
      ref={root}
      className="ab-eyes"
      data-mood={mood || undefined}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
    >
      <g className="ab-eyes-look">
        <g className="ab-eyes-open">
          <rect x="10.3" y="11.2" width="7.4" height="17" rx="3.7" />
          <rect x="22.3" y="11.2" width="7.4" height="17" rx="3.7" />
        </g>
        <path className="ab-eyes-happy" d="M9.8 22q4.2-6.6 8.4 0M21.8 22q4.2-6.6 8.4 0" />
        <path className="ab-eyes-sleep" d="M10.3 21.4q3.7 3.2 7.4 0M22.3 21.4q3.7 3.2 7.4 0" />
      </g>
    </svg>
  )
}

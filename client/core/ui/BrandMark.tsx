import React from './react.ts'
import { useEffect, useRef, useState } from './react.ts'

export function BrandMark({ size = 38, interactive = false }) {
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
    const center = () => {
      face.current?.style.removeProperty('--x')
      face.current?.style.removeProperty('--y')
    }
    const track = (e) => {
      if (media.matches) return
      x = e.clientX
      y = e.clientY
      clearTimeout(timer)
      timer = setTimeout(center, 3000)
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const el = face.current
        if (!el) return
        const b = el.getBoundingClientRect(),
          dx = x - b.left - b.width / 2,
          dy = y - b.top - b.height / 2
        const scale = 8 / Math.max(100, Math.hypot(dx, dy))
        el.style.setProperty('--x', dx * scale + 'px')
        el.style.setProperty('--y', dy * scale + 'px')
      })
    }
    window.addEventListener('pointermove', track)
    media.addEventListener('change', center)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', track)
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
  const Face = interactive ? 'button' : 'span'
  return (
    <Face
      ref={face}
      className="ab-orbit-avatar"
      style={{ width: size, height: size }}
      data-stars={stars || undefined}
      {...(interactive ? { type: 'button', onClick: tap, 'aria-label': '灵境以太头像' } : { 'aria-hidden': true })}
    >
      <svg viewBox="12 12 176 176" aria-hidden="true" focusable="false">
        <g fill="#141e69">
          <path className="ab-avatar-body" d="M94.8 167.7C103.2 157.4 102.6 146.1 89.4 140.3C79.6 136 63 136.1 51.3 128.6C39.1 120.7 36.5 109.8 40.5 94.1C48.7 63.4 77.1 33.9 108.3 31.9C133.1 30.1 151.5 44.3 157.3 67.7C158.9 74.2 158.8 79.5 154.9 80.9C151 82.4 148.2 79.9 147.5 76C142.3 52.4 128.1 42.2 108.5 43.7C84.9 45.3 60.8 67.8 50.9 90.5C44.3 106.2 49.1 117.2 66.3 123.1C78.1 127.4 94.3 127.8 104.1 135.8C117 146.4 109.7 162.4 94.8 167.7Z" />
          <path className="ab-avatar-bubble" d="M146 110.7C148.1 103.6 148.5 96.7 148.7 91.2C148.8 84 157.6 83.7 158 90.7C158.4 96.2 157.8 101.5 156.4 106.7ZM143.4 115.4L155.6 110.1C150.7 124.8 137.5 136.5 120.7 137.5C114.6 138 113.1 134.9 118.5 133.3C130 130.4 138.5 123.4 143.4 115.4Z" />
          <g className="ab-avatar-ring">
            <path d="M37.4 103.4C21.5 113.6 25.2 121.1 46.3 126.9C19.6 124.4 15.1 112.6 37.4 103.4ZM87.2 126.1C111.1 124.6 144 115.8 162.2 105.6C176 98 177.6 91.2 162.7 86C181.5 87.3 184.3 96.7 167.6 106.5C147.1 118.1 111 126.6 87.2 126.1Z" />
          </g>
          <path className="ab-avatar-star" d="M168.8 68.1C169.7 73.4 171.5 75.2 176.3 76.2C171.6 77 169.6 79.2 168.8 84.4C168 79.1 166.1 77.1 161.4 76.2C166.2 75.1 168 73.2 168.8 68.1Z" />
          <g className="ab-avatar-gaze" fill="#00b7c2">
            <g className="ab-avatar-lids">
              <rect x="78.8" y="75" width="16" height="30.2" rx="8" />
              <rect x="113" y="88.8" width="14.1" height="24.7" rx="7" />
            </g>
            <path className="ab-avatar-smile" d="M79 93q8-11 16 0m18 11q7-10 14 0" fill="none" stroke="#00b7c2" strokeWidth="4" strokeLinecap="round" />
            <g className="ab-avatar-star-eyes">
              <path d="m86.8 76 3 10 6.8 4.1-6.8 4-3 10-3-10-6.8-4 6.8-4.1Z M120 89l2.7 8.4 5.7 3.6-5.7 3.5-2.7 8.5-2.6-8.5-5.8-3.5 5.8-3.6Z" />
            </g>
          </g>
        </g>
      </svg>
    </Face>
  )
}

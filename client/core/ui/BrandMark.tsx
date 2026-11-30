import React from './react.ts'
import { useEffect, useRef, useState } from './react.ts'

export function BrandMark({ size = 30, orbit = false }) {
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
        const scale = (b.width * 0.06) / Math.max(100, Math.hypot(dx, dy))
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
  const Face = orbit ? 'button' : 'span'
  return (
    <Face
      ref={face}
      className="v2-face"
      style={{ width: size, height: size }}
      data-stars={stars || undefined}
      {...(orbit ? { type: 'button', onClick: tap, 'aria-label': '灵境以太头像' } : { 'aria-hidden': true })}
    >
      {orbit && <span className="v2-orbit" />}
      <span className="v2-eyes">
        <i />
        <i />
      </span>
    </Face>
  )
}

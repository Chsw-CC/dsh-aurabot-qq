import React from './ui/react.ts'
import { cx } from './ui/ui.ts'

function LogLine({ e }) {
  return (
    <div className={cx('ab-log', e.level)}>
      <span className="t">{e.time}</span>
      <span className="a">{String(e.level).toUpperCase()}</span>
      <span className="m">
        {e.area && '[' + e.area + '] '}
        {e.text}
      </span>
    </div>
  )
}

export { LogLine }

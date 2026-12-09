import styles from './panel.css'
import React from '../../core/ui/react.ts'
import { Card, Row, Switch } from '../../core/ui/ui.ts'
import { useEffect, useState } from '../../core/ui/react.ts'
import { themes } from '../../../src/core/config/themes.ts'
import { followsMode, schemeIds } from '../../../src/core/config/appearance-css.ts'
import { resolvedKey } from '../system/theme-state.ts'
export { initialAppearance } from '../system/theme-state.ts'
export function Appearance({
  appearance,
  changeAppearance,
  systemDark,
  extraThemes = {},
  onboarding = false,
}) {
  const [preview, setPreview] = useState(appearance)
  useEffect(() => setPreview(appearance), [appearance])
  const palettes = { ...themes, ...extraThemes }
  const key = resolvedKey(preview, systemDark, extraThemes)
  const supportsModes = followsMode(appearance.scheme)
  const select = (field, value, event) => {
    const next = { ...appearance, [field]: value }
    setPreview(next)
    changeAppearance(next, event)
  }
  const choices = (field, options) => (
    <div className="ab-seg">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={appearance[field] === id}
          className={appearance[field] === id ? 'on' : ''}
          onClick={(e) => select(field, id, e)}
        >
          {label}
        </button>
      ))}
    </div>
  )
  const modes = supportsModes && (
    <Card title="明暗模式">
      {choices('mode', [
        ['system', '跟随系统'],
        ['light', '浅色'],
        ['dark', '暗色'],
      ])}
      {appearance.scheme === 'default' && (
        <div>
          <h4>强调色</h4>
          {choices('accent', [
            ['ink', '墨青'],
            ['rose', '樱粉'],
            ['mono', '黑白'],
          ])}
        </div>
      )}
    </Card>
  )
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      {onboarding && modes}
      <Card title="配色方案" desc="默认与简约黑白支持浅色、暗色和跟随系统。">
        <div className="v2-themes">
          {[...schemeIds, ...Object.keys(extraThemes)].map((id) => {
            const theme =
              palettes[resolvedKey({ ...appearance, scheme: id }, systemDark, extraThemes)]
            return (
              <button
                type="button"
                key={id}
                aria-pressed={appearance.scheme === id}
                onClick={(e) => select('scheme', id, e)}
              >
                <span
                  className="v2-sample"
                  data-scheme={resolvedKey({ ...appearance, scheme: id }, systemDark, extraThemes)}
                >
                  <i>
                    {theme.dots.split(' ').map((color, i) => (
                      <b key={i} style={{ background: color }} />
                    ))}
                  </i>
                </span>
                <span>{theme.name}</span>
                {appearance.scheme === id && <em aria-hidden>✓</em>}
              </button>
            )
          })}
        </div>
      </Card>
      {!onboarding && modes}
      {!onboarding && (
        <Card title="动效与性能">
          <Row
            label="精简动效"
            hint="关闭过渡动画与界面微动效，显著降低集成显卡与移动端的渲染开销。"
          >
            <Switch
              label="精简动效"
              on={Boolean(appearance.reducedMotion)}
              onChange={(v) => select('reducedMotion', v, null)}
            />
          </Row>
        </Card>
      )}
      {!onboarding && (
        <Card title="实时预览">
          <section className="v2-preview" data-scheme={key} data-accent={preview.accent}>
            <b>沙盒机器人</b>
            <span>✓ 在线</span>
            <p>
              接收消息
              <i className="v2-preview-switch" />
            </p>
            <blockquote>收到，我在这里。</blockquote>
          </section>
        </Card>
      )}
    </div>
  )
}

import React, { useState } from '../../core/ui/react.ts'
import { navIcon } from '../../core/ui/icons.ts'
import { Btn } from '../../core/ui/ui.ts'
import type { BotScopeOption } from './bot-scope-state.ts'
export {
  applyScopedDraftUpdate,
  buildScopedDraft,
  buildScopedFieldDefaults,
  collectBotScopeOptions,
  supportsAdapterScope,
  type BotScopeOption,
} from './bot-scope-state.ts'

export function AdapterScopePicker({
  options,
  selectedKey,
  disabled = false,
  onSelect,
  onAdd,
  onRemove,
}: {
  options: BotScopeOption[]
  selectedKey: string
  disabled?: boolean
  onSelect: (key: string) => void
  onAdd: (opt: BotScopeOption) => void
  onRemove: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const active = options.find((opt) => opt.key === selectedKey) || null
  const configuredScopes = options.filter((opt) => opt.added || opt.hasOverride)
  const addableScopes = options.filter((opt) => !opt.added && !opt.hasOverride)

  return (
    <div
      className="ab-reset-picker ab-scope-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false)
          e.currentTarget.querySelector<HTMLElement>('.ab-scope-trigger')?.focus()
        }
      }}
    >
      <button
        type="button"
        className="ab-scope-trigger"
        aria-label="配置作用域"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={
          active ? `当前配置仅作用于：${active.label}` : '当前配置作用于所有适配器（默认配置）'
        }
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ab-scope-trigger-text">
          {active ? `作用于：${active.shortLabel}` : '作用于：所有适配器'}
        </span>
        <span className="ab-scope-trigger-caret" aria-hidden>
          {navIcon('m6 9 6 6 6-6')}
        </span>
      </button>
      {open && (
        <div className="ab-reset-options ab-scope-menu" role="menu">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!selectedKey}
            className={'ab-scope-item' + (!selectedKey ? ' is-active' : '')}
            onClick={() => {
              onSelect('')
              setOpen(false)
            }}
          >
            <span className="ab-scope-item-label">所有适配器（默认配置）</span>
            {!selectedKey && (
              <span className="ab-scope-check" aria-hidden>
                ✓
              </span>
            )}
          </button>
          {configuredScopes.map((opt) => (
            <div
              key={opt.key}
              className={'ab-scope-row' + (selectedKey === opt.key ? ' is-active' : '')}
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selectedKey === opt.key}
                className="ab-scope-item"
                title={opt.label}
                onClick={() => {
                  onSelect(opt.key)
                  setOpen(false)
                }}
              >
                <span className="ab-scope-item-label">{opt.label}</span>
                {selectedKey === opt.key && (
                  <span className="ab-scope-check" aria-hidden>
                    ✓
                  </span>
                )}
              </button>
              <button
                type="button"
                className="ab-scope-remove"
                title="移除此适配器的单独配置，恢复跟随所有适配器"
                aria-label={`移除 ${opt.shortLabel} 的单独配置`}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(opt.key)
                  setOpen(false)
                }}
              >
                ×
              </button>
            </div>
          ))}
          <div className="ab-scope-divider" />
          <div className="ab-scope-section-title">添加适配器配置</div>
          {addableScopes.length > 0 ? (
            addableScopes.map((opt) => (
              <button
                key={'add:' + opt.key}
                type="button"
                role="menuitem"
                className="ab-scope-item ab-scope-add"
                title={`为 ${opt.label} 单独添加一份配置`}
                onClick={() => {
                  onAdd(opt)
                  setOpen(false)
                }}
              >
                <span className="ab-scope-plus" aria-hidden>
                  +
                </span>
                <span className="ab-scope-item-label">{opt.label}</span>
              </button>
            ))
          ) : (
            <small className="ab-scope-empty">
              {options.length ? '所有已配置适配器均已添加单独配置' : '暂无已添加的适配器'}
            </small>
          )}
        </div>
      )}
    </div>
  )
}

export function AdapterScopeStrip({
  options,
  selectedKey,
  overrideCount = 0,
  disabled = false,
  onSelect,
  onAdd,
  onRemove,
}: {
  options: BotScopeOption[]
  selectedKey: string
  overrideCount?: number
  disabled?: boolean
  onSelect: (key: string) => void
  onAdd: (opt: BotScopeOption) => void
  onRemove: (key: string) => void
}) {
  const [addOpen, setAddOpen] = useState(false)
  const configuredScopes = options.filter((opt) => opt.added || opt.hasOverride)
  const addableScopes = options.filter((opt) => !opt.added && !opt.hasOverride)
  const active = options.find((opt) => opt.key === selectedKey) || null

  return (
    <div className="ab-scope-strip" role="region" aria-label="配置作用域">
      <div className="ab-scope-strip-row">
        <div className="ab-scope-tabs" role="tablist" aria-label="适配器作用域切换">
          <button
            type="button"
            role="tab"
            aria-selected={!selectedKey}
            className={'ab-scope-tab' + (!selectedKey ? ' is-active' : '')}
            disabled={disabled}
            onClick={() => onSelect('')}
          >
            全部适配器
          </button>
          {configuredScopes.map((opt) => (
            <div
              key={opt.key}
              className={'ab-scope-tab-pill' + (selectedKey === opt.key ? ' is-active' : '')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedKey === opt.key}
                className="ab-scope-tab-btn"
                title={opt.label}
                disabled={disabled}
                onClick={() => onSelect(opt.key)}
              >
                <span>{opt.shortLabel}</span>
              </button>
              <button
                type="button"
                className="ab-scope-tab-remove"
                title={`移除 ${opt.shortLabel} 的单独配置`}
                aria-label={`移除 ${opt.shortLabel} 的单独配置`}
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(opt.key)
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div
          className="ab-scope-add-wrap"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAddOpen(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setAddOpen(false)
              e.currentTarget.querySelector<HTMLElement>('.ab-scope-add-trigger')?.focus()
            }
          }}
        >
          <button
            type="button"
            className="ab-btn sm ab-scope-add-trigger"
            aria-haspopup="menu"
            aria-expanded={addOpen}
            disabled={disabled || addableScopes.length === 0}
            title={
              addableScopes.length > 0
                ? '为某一个适配器单独覆盖配置'
                : options.length > 0
                  ? '所有已添加的适配器均已单独配置'
                  : '请先在「平台机器人」中添加适配器'
            }
            onClick={() => setAddOpen((prev) => !prev)}
          >
            ＋ 为适配器单独配置
          </button>
          {addOpen && addableScopes.length > 0 && (
            <div className="ab-field-menu ab-scope-add-menu" role="menu">
              {addableScopes.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="menuitem"
                  className="ab-field-menu-item"
                  onClick={() => {
                    onAdd(opt)
                    setAddOpen(false)
                  }}
                >
                  <span className="ab-scope-plus" aria-hidden>
                    +
                  </span>
                  <span className="ab-scope-item-label">{opt.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {active ? (
        <p className="ab-scope-strip-hint" role="status">
          正在编辑「{active.label}」的单独配置
          {overrideCount > 0 ? `（已覆盖 ${overrideCount} 项）` : ''}
          ，未单独修改的项沿用「全部适配器」的默认配置。
        </p>
      ) : null}
    </div>
  )
}

export function AdapterScopeBanner({
  activeBot,
  overrideCount,
  onSelectAll,
  onRemove,
}: {
  activeBot: BotScopeOption | null
  overrideCount: number
  onSelectAll: () => void
  onRemove: () => void
}) {
  if (!activeBot) return null
  return (
    <div className="ab-note ab-scope-banner" role="status">
      <span>
        当前正在编辑「{activeBot.label}」的单独配置
        {overrideCount > 0 ? `（已覆盖 ${overrideCount} 项）` : ''}
        ，未修改的项继续沿用「所有适配器」的默认配置。
      </span>
      <div className="ab-scope-banner-actions">
        <Btn small kind="ghost" onClick={onSelectAll}>
          切回所有适配器
        </Btn>
        <Btn small kind="ghost" onClick={onRemove}>
          移除单独配置
        </Btn>
      </div>
    </div>
  )
}

export function BotScopeBar({
  options,
  selectedKey,
  hasOverride,
  onSelect,
  onResetOverride,
}: {
  options: BotScopeOption[]
  selectedKey: string
  hasOverride: boolean
  onSelect: (key: string) => void
  onResetOverride?: () => void
}) {
  if (!options.length) return null
  return (
    <div
      className="ab-flex"
      style={{ alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}
    >
      <label
        className="ab-small ab-muted"
        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
      >
        配置作用域
        <select
          className="ab-input"
          aria-label="配置作用域"
          value={selectedKey}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="">所有适配器（默认配置）</option>
          {options.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
      {selectedKey ? (
        <>
          <span className="ab-badge">{hasOverride ? '已单独覆盖' : '当前跟随所有适配器'}</span>
          {hasOverride && onResetOverride ? (
            <Btn small kind="ghost" onClick={onResetOverride}>
              移除单独配置
            </Btn>
          ) : null}
        </>
      ) : (
        <span className="ab-small ab-muted">修改默认配置会影响所有未单独覆盖的适配器</span>
      )}
    </div>
  )
}

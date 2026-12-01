import React from '../../core/ui/react.ts'
import { accountName, isAccountEnabled } from '../../core/ui/bot-account.ts'
import { RegexTools } from '../../../packages/modules/outbound-filter/web/client.ts'
import { useId } from '../../core/ui/react.ts'
import { Btn, ResetValue, Row, Select, Switch } from '../../core/ui/ui.ts'

interface Field {
  key: string
  type: string
  label?: string
  role?: string
  rows?: [number, number]
  hint?: string
  placeholder?: string
  min?: number
  max?: number
  step?: number
  default?: unknown
  options?: (string | { value: string; label?: string })[]
  item?: Field
  fields?: Field[]
  visibleWhen?: string
  hidden?: boolean
}
interface Props {
  field: Field
  accounts?: { id: string; platform: string; selfId?: string; appId?: string; nickname?: string; enabled?: boolean }[]
  value: unknown
  onChange: (value: unknown) => void
  saved?: boolean
}

export function fieldVisible(field: { hidden?: boolean; visibleWhen?: string }, siblings: object): boolean {
  return !field.hidden && (!field.visibleWhen || siblings[field.visibleWhen] === true)
}

function initial(field: Field): unknown {
  if (field.default !== undefined) return structuredClone(field.default)
  if (field.item) return []
  if (field.fields) return Object.fromEntries(field.fields.map((f) => [f.key, initial(f)]))
  if (field.type === 'boolean' || field.type === 'switch') return false
  if (field.type === 'number') return field.min ?? 0
  if (field.type === 'select') {
    const option = field.options?.[0]
    return typeof option === 'string' ? option : (option?.value ?? '')
  }
  return ''
}

export function SchemaField({ field, value, onChange, saved = false, accounts = [] }: Props) {
  const reset = () => onChange(saved && field.type === 'password' ? null : initial(field))
  return (
    <ResetValue
      label={field.label || field.key}
      onReset={reset}
      modified={
        saved ||
        (value !== undefined && JSON.stringify(value) !== JSON.stringify(field.default ?? initial(field)))
      }
    >
      <FieldInput field={field} value={value} onChange={onChange} saved={saved} accounts={accounts} />
    </ResetValue>
  )
}

function FieldInput({ field, value, onChange, saved, accounts }: Props) {
  const groupName = useId()
  const label = field.label || field.key
  let input
  if (field.item) {
    const item = field.item
    const rows = Array.isArray(value) ? value : []
    if (field.role === 'table' && item.fields) {
      const columns = item.fields.filter((column) => !column.hidden)
      const renderRow = (row, index) => {
        const data = row && typeof row === 'object' ? row : {}
        const cells = columns.map((column) => {
          const update = (next) =>
            onChange(rows.map((value, i) => (i === index ? { ...data, [column.key]: next } : value)))
          return (
            <td key={column.key}>
              {fieldVisible(column, data) && (
                <SchemaField accounts={accounts} field={column} value={data[column.key]} onChange={update} />
              )}
            </td>
          )
        })
        return (
          <tr key={index}>
            {cells}
            <td>
              <Btn small onClick={() => onChange(rows.filter((_, i) => i !== index))}>
                移除
              </Btn>
            </td>
          </tr>
        )
      }
      return (
        <div className="ab-schema-table">
          <table className="ab-table">
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.key}>{column.label || column.key}</th>
                ))}
                <th>操作</th>
              </tr>
            </thead>
            <tbody>{rows.map(renderRow)}</tbody>
          </table>
          <Btn small onClick={() => onChange([...rows, initial(item)])}>
            添加一项
          </Btn>
        </div>
      )
    }
    input = (
      <div className="ab-schema-list">
        {rows.map((row, index) => (
          <div key={index} className="ab-schema-item">
            <SchemaField
              accounts={accounts}
              field={{
                ...item,
                default:
                  Array.isArray(field.default) && index < field.default.length
                    ? field.default[index]
                    : item.default,
                label: (item.label || label) + ' · ' + (index + 1),
              }}
              value={row}
              onChange={(next) => onChange(rows.map((previous, i) => (i === index ? next : previous)))}
            />
            <button
              type="button"
              className="ab-schema-remove"
              title="移除此项"
              aria-label={'移除' + label + '第 ' + (index + 1) + ' 项'}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </div>
        ))}
        <Btn small onClick={() => onChange([...rows, initial(item)])}>
          ＋ 添加一项
        </Btn>
        {field.role === 'regex' && (
          <RegexTools patterns={rows} append={(rule) => onChange([...rows, rule])} />
        )}
      </div>
    )
  } else if (field.fields) {
    const data = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    input = (
      <div className="ab-schema-object">
        {field.fields
          .filter((s) => fieldVisible(s, data))
          .map((s) => (
            <Row key={s.key} label={s.label || s.key}>
              <SchemaField
                accounts={accounts}
                field={s}
                value={data[s.key] ?? s.default}
                onChange={(next) => onChange({ ...data, [s.key]: next })}
              />
            </Row>
          ))}
      </div>
    )
  } else if (field.type === 'switch' || field.type === 'boolean') {
    input = <Switch on={value === true} onChange={onChange} title={label} />
  } else if (field.role === 'qq-bot') {
    const rows = accounts.filter((row) => row.platform === 'qq' && isAccountEnabled(row))
    const options = rows.map((row) => ({
      value: row.id,
      label: accountName(row, rows) + (row.selfId && (!row.appId || row.nickname) ? ' · ' + (row.appId || row.selfId) : ''),
    }))
    if (value && !options.some((option) => option.value === value))
      options.push({ value: String(value), label: String(value) + '（当前不可用）' })
    input = (
      <Select
        value={value || ''}
        onChange={onChange}
        options={[{ value: '', label: '自动（唯一 QQ 账号）' }, ...options]}
      />
    )
  } else if (field.type === 'select' && field.role === 'radio') {
    input = (
      <div className="ab-radio-options" role="radiogroup" aria-label={label}>
        {(field.options || []).map((option) => {
          const choice = typeof option === 'string' ? { value: option, label: option } : option
          return (
            <label key={choice.value} className="ab-radio-option">
              <input
                type="radio"
                name={groupName}
                checked={choice.value === (value ?? initial(field))}
                onChange={() => onChange(choice.value)}
              />
              {choice.label || choice.value}
            </label>
          )
        })}
      </div>
    )
  } else if (field.type === 'select') {
    const options = (field.options || []).map((o) => (typeof o === 'string' ? { value: o, label: o } : { ...o, label: o.label ?? o.value }))
    input = (
      <Select
        value={value ?? initial(field)}
        options={options}
        compact={
          options.length > 0 && options.every((option) => String(option.label || option.value).length <= 6)
        }
        onChange={onChange}
      />
    )
  } else {
    const number = field.type === 'number'
    const secret = field.type === 'password'
    const Control = field.type === 'textarea' ? 'textarea' : 'input'
    input = (
      <Control
        data-empty={value == null || value === '' || undefined}
        className={Control === 'textarea' ? 'ab-textarea wide' : 'ab-input'}
        rows={Control === 'textarea' ? field.rows?.[0] : undefined}
        style={
          Control === 'textarea' && field.rows
            ? {
                fieldSizing: 'content',
                lineHeight: '1.5em',
                paddingBlock: '6px',
                minHeight: 'calc(' + field.rows[0] * 1.5 + 'em + 14px)',
                maxHeight: 'calc(' + field.rows[1] * 1.5 + 'em + 14px)',
                overflowY: 'auto',
                resize: 'none',
                boxSizing: 'border-box',
              }
            : undefined
        }
        aria-label={label}
        type={number ? 'number' : secret ? 'password' : field.role === 'time' ? 'time' : 'text'}
        value={String(value ?? '')}
        min={field.min}
        max={field.max}
        step={field.step}
        placeholder={secret && saved ? '已保存，留空保留' : field.placeholder}
        onChange={(e) => onChange(number && e.target.value !== '' ? Number(e.target.value) : e.target.value)}
      />
    )
  }
  if (field.role === 'link' && field.type !== 'password') {
    let href = ''
    try {
      const url = new URL(String(value || ''))
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) href = url.href
    } catch {}
    return (
      <div className="ab-link-field">
        {input}
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={'访问' + label}
            title="访问链接"
          >
            ↗
          </a>
        )}
      </div>
    )
  }
  if (saved && field.type === 'password' && (field.fields || field.item)) {
    return (
      <div className="ab-grid">
        <small>已保存。编辑后将整体替换此组配置。</small>
        {input}
      </div>
    )
  }
  return input
}

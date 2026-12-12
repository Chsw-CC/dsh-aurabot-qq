import { alternativeConfigured } from '../../../src/core/config/shape/required.ts'
import React, { useState } from '../../core/ui/react.ts'
import { Row } from '../../core/ui/ui.ts'
import { isFieldValueEmpty } from './SchemaField.tsx'

export function SchemaRows({
  fields,
  render,
  sections = [],
  requiredLabel = '必填',
  values = undefined,
  savedFlags = undefined,
}: {
  fields: any[]
  render: (field: any) => any
  sections?: any[]
  requiredLabel?: string
  values?: Record<string, unknown>
  savedFlags?: Record<string, unknown>
}) {
  const [query, setQuery] = useState('')
  const searchable = fields.length >= 12
  const needle = searchable ? query.trim().toLocaleLowerCase() : ''
  const matches = needle
    ? fields.filter((field) =>
        [field.label, field.key, field.hint].some((text) =>
          text?.toLocaleLowerCase().includes(needle),
        ),
      )
    : fields
  const row = (source) => {
    const field = alternativeConfigured(source.requiredUnless, values || {}, savedFlags ?? values)
      ? { ...source, required: false }
      : source
    const title = field.label || field.key
    const label =
      field.required && !title.includes('必填') ? title + '（' + requiredLabel + '）' : title
    const command = /^(\/[^\s]+) · (.+)$/.exec(label)
    const emptyRequired = Boolean(
      field.required &&
        values &&
        isFieldValueEmpty(
          field,
          values[field.key],
          Boolean(savedFlags?.[field.key + 'Set'] ?? values[field.key + 'Set']),
        ),
    )
    return (
      <Row
        key={field.key}
        fieldKey={field.key}
        required={Boolean(field.required)}
        emptyRequired={emptyRequired}
        label={command ? <code className="ab-command-name">{command[1]}</code> : label}
        hint={field.hint && field.hint !== label ? field.hint : command?.[2]}
      >
        {render(field)}
      </Row>
    )
  }
  const remaining = new Map(matches.map((field) => [field.key, field] as const))
  const declared = [...new Set<string>(matches.map((f) => f.section).filter(Boolean))].map(
    (title) => ({ title, fields: matches.filter((f) => f.section === title).map((f) => f.key) }),
  )
  const groups = [...sections, ...declared].map((section) => {
    const rows = []
    for (const key of section.fields) {
      if (!remaining.has(key)) continue
      rows.push(row(remaining.get(key)))
      remaining.delete(key)
    }
    return rows.length ? (
      <React.Fragment key={section.title}>
        <h4 className="ab-schema-heading">{section.title}</h4>
        {rows}
      </React.Fragment>
    ) : null
  })
  return (
    <React.Fragment>
      {searchable && (
        <div className="ab-schema-find">
          <input
            className="ab-input"
            type="search"
            placeholder="查找配置项"
            aria-label="查找配置项"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-empty={(query ?? '') === '' || undefined}
          />
          <small role="status">
            {needle ? matches.length + ' / ' + fields.length + ' 项' : fields.length + ' 项'}
          </small>
        </div>
      )}
      {needle && !matches.length && <p className="ab-desc">没有匹配的配置项。</p>}
      {groups}
      {[...remaining.values()].map(row)}
    </React.Fragment>
  )
}

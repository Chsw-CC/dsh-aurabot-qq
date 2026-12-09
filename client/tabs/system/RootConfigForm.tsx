import { schemaToSettings, type SchemaNode } from '../../../src/core/config/shape/schema.ts'
import React from '../../core/ui/react.ts'
import { Btn, Card, FieldDefaults, FieldSaved } from '../../core/ui/ui.ts'
import { getPath, setPath } from '../../core/ui/format.ts'
import { SchemaField, fieldVisible } from './SchemaField.tsx'
import { SchemaRows } from './SchemaRows.tsx'

type RedirectRule = { tab: string; label?: string; hint?: string }

export function rootConfigPage(
  config: SchemaNode,
  title: string,
  options?: { redirects?: Record<string, Record<string, RedirectRule>> },
) {
  const fields = schemaToSettings(config)
  const redirects = options?.redirects || {}
  return function RootConfigForm({
    draft,
    setDraft,
    go,
  }: {
    draft: any
    setDraft: any
    go?: (tab: string) => void
  }) {
    const defaults = React.useContext(FieldDefaults)
    const saved = React.useContext(FieldSaved)
    const values = Object.fromEntries(fields.map((field) => [field.key, getPath(draft, field.key)]))
    const savedFlags = Object.fromEntries(
      fields.map((field) => [field.key + 'Set', getPath(draft, field.key + 'Set') === true]),
    )
    const activeRedirects = Object.entries(redirects)
      .map(([key, map]) => map[String(values[key] ?? '')])
      .filter(Boolean)
    return (
      <Card title={title} className="ab-schema-form">
        {activeRedirects.map((rule, index) => (
          <div
            key={index}
            className="ab-note ab-flex"
            style={{ gap: 10, flexWrap: 'wrap', marginBottom: 12 }}
          >
            <span>{rule.hint || '该接口统一在「自定义服务」中配置。'}</span>
            <Btn small kind="primary" onClick={() => go?.(rule.tab)}>
              {rule.label || '前往自定义服务 →'}
            </Btn>
          </div>
        ))}
        <SchemaRows
          fields={fields.filter((field) => fieldVisible(field, values))}
          values={values}
          savedFlags={savedFlags}
          render={(field) => (
            <SchemaField
              siblings={values}
              field={{ ...field, default: getPath(defaults, field.key) }}
              value={values[field.key]}
              savedValue={getPath(saved, field.key)}
              saved={getPath(draft, field.key + 'Set') === true}
              onChange={(value) => {
                const rule = redirects[field.key]?.[String(value ?? '')]
                if (rule && go) {
                  go(rule.tab)
                  return
                }
                setDraft((current) => setPath(current, field.key, value))
              }}
            />
          )}
        />
      </Card>
    )
  }
}

import { schemaToSettings, type SchemaNode } from '../../../src/core/config/shape/schema.ts'
import React from '../../core/ui/react.ts'
import { Card, FieldDefaults, FieldSaved } from '../../core/ui/ui.ts'
import { getPath, setPath } from '../../core/ui/format.ts'
import { SchemaField, fieldVisible } from './SchemaField.tsx'
import { SchemaRows } from './SchemaRows.tsx'

/** Render a schema against existing root config paths, using the host's effective defaults. */
export function rootConfigPage(config: SchemaNode, title: string) {
  const fields = schemaToSettings(config)
  return function RootConfigForm({ draft, setDraft }) {
    const defaults = React.useContext(FieldDefaults)
    const saved = React.useContext(FieldSaved)
    const values = Object.fromEntries(fields.map(field => [field.key, getPath(draft, field.key)]))
    const savedFlags = Object.fromEntries(fields.map(field => [field.key + 'Set', getPath(draft, field.key + 'Set') === true]))
    return (
      <Card title={title} className="ab-schema-form">
        <SchemaRows
          fields={fields.filter(field => fieldVisible(field, values))}
          values={values}
          savedFlags={savedFlags}
          render={field => (
          <SchemaField
            siblings={values}
            field={{ ...field, default: getPath(defaults, field.key) }}
            value={values[field.key]}
            savedValue={getPath(saved, field.key)}
            saved={getPath(draft, field.key + 'Set') === true}
            onChange={value => setDraft(current => setPath(current, field.key, value))}
          />
        )} />
      </Card>
    )
  }
}

import React from './react.ts'

/** Compatibility renderer supplied to installed panel.js files. */
export function h(type, props?, ...children) {
  if ((type === 'textarea' || type === 'input' || type === 'select') && props && 'value' in props &&
      (props.value == null || props.value === '') && !props.checked) {
    props = { ...props, 'data-empty': true }
  }
  return React.createElement(type, props, ...children)
}

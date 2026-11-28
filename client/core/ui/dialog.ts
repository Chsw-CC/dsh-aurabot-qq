interface DialogOptions {
  title: string
  message: string
  accept?: string
  discard?: string
  check?: string
  input?: string
}

export function askDialog(options: DialogOptions): Promise<{ action: string; checked: boolean; value: string }> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'ab-dialog'
    dialog.setAttribute('aria-label', options.title)
    const add = (tag: string, text: string, parent: HTMLElement = dialog) => {
      const element = document.createElement(tag)
      element.textContent = text
      parent.append(element)
      return element
    }
    add('h3', options.title)
    add('p', options.message)
    const input = document.createElement('input')
    if (options.input !== undefined) {
      input.value = options.input
      input.className = 'ab-input'
      input.setAttribute('aria-label', options.title)
      dialog.append(input)
    }
    const check = document.createElement('input')
    if (options.check) {
      check.type = 'checkbox'
      check.checked = true
      add('label', options.check).prepend(check)
    }
    const actions = add('div', '')
    actions.className = 'ab-dialog-actions'
    for (const [action, label] of [['cancel', options.discard ? '留在此页' : '取消'], ['discard', options.discard], ['accept', options.accept || '确定']]) {
      if (!label) continue
      const button = add('button', label, actions)
      button.className = 'ab-btn' + (action === 'accept' ? ' primary' : '')
      button.onclick = () => dialog.close(action)
    }
    dialog.onclose = () => {
      dialog.remove()
      resolve({ action: dialog.returnValue || 'cancel', checked: check.checked, value: input.value })
    }
    const root = document.activeElement?.closest('.ab-root') || document.querySelector('.ab-root') || document.body
    root.append(dialog)
    dialog.showModal()
    if (options.input !== undefined) { input.focus(); input.select() }
    else actions.querySelector('button')?.focus()
  })
}
export async function confirmAction(message: string) {
  return (await askDialog({ title: '确认操作', message })).action === 'accept'
}
export async function askText(message: string, input: string) {
  const r = await askDialog({ title: '编辑内容', message, input })
  return r.action === 'accept' ? r.value : null
}
export async function confirmRemoval(name: string, message: string) {
  const result = await askDialog({ title: '卸载' + name, message, accept: '确认卸载', check: '同时清除插件数据和设置' })
  return result.action === 'accept' ? result.checked : null
}

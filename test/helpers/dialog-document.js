// Drive the same dialog buttons and close event that the browser uses.
export function dialogDocument(confirm) {
  function element(tag) {
    return {
      tag, children: [],
      append(child) { this.children.push(child) },
      setAttribute() {}, remove() {}, focus() {},
      querySelector(tag) { return this.children.find(child => child.tag === tag) },
      showModal() {
        const accepted = confirm(this.querySelector('p').textContent)
        const buttons = this.querySelector('div').children
        buttons[accepted ? buttons.length - 1 : 0].onclick()
      },
      close(action) { this.returnValue = action; this.onclose() },
    }
  }
  return { createElement: element, body: element('body'), querySelector: () => null }
}

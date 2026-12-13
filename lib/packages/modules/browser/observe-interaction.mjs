;(() => {
  if (globalThis.lastAurabotInteraction !== undefined) return
  globalThis.lastAurabotInteraction = Date.now()
  const touch = (event) => {
    if (event.isTrusted) globalThis.lastAurabotInteraction = Date.now()
  }
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'pointermove']) {
    document.addEventListener(name, touch, { capture: true, passive: true })
  }
})()

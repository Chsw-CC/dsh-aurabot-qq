export interface CaptureDeps {
  captureStore: { run: (sent: any[], fn: () => any) => any }
  simulationStore: { run: (flag: boolean, fn: () => any) => any }
  turnState: any
  sessionKey: (id: string) => string
}

export function createCapture({
  captureStore,
  simulationStore,
  turnState,
  sessionKey,
}: CaptureDeps) {
  async function capture(fn: () => any, { simulate = false }: { simulate?: boolean } = {}) {
    const sent: any[] = []
    const run = () => captureStore.run(sent, fn)
    try {
      const result = simulate ? await simulationStore.run(true, run) : await run()
      return { result, sent }
    } finally {
      Object.defineProperty(sent, 'closed', { value: true, enumerable: false })
    }
  }

  function simulateTurn(sessionId: string, senders: string[]) {
    turnState.set(sessionKey(sessionId), {
      lastTurn: -1,
      text: '',
      senders: new Set(senders.map(String)),
    })
  }

  return { capture, simulateTurn }
}

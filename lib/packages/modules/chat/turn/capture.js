export function createCapture({ captureStore, simulationStore, turnState, sessionKey, }) {
    async function capture(fn, { simulate = false } = {}) {
        const sent = [];
        const run = () => captureStore.run(sent, fn);
        try {
            const result = simulate ? await simulationStore.run(true, run) : await run();
            return { result, sent };
        }
        finally {
            Object.defineProperty(sent, 'closed', { value: true, enumerable: false });
        }
    }
    function simulateTurn(sessionId, senders) {
        turnState.set(sessionKey(sessionId), {
            lastTurn: -1,
            text: '',
            senders: new Set(senders.map(String)),
        });
    }
    return { capture, simulateTurn };
}

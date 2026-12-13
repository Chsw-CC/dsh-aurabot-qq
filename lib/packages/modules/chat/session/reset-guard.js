const hosts = new WeakMap();
function state(host) {
    let value = hosts.get(host);
    if (!value) {
        value = { paused: false, opening: new Set() };
        hosts.set(host, value);
    }
    return value;
}
export async function openHarnessSession(host, open) {
    const sessions = state(host);
    if (sessions.paused)
        throw Error('AuraBot 正在重置数据，请稍后重试');
    const task = Promise.resolve().then(open);
    sessions.opening.add(task);
    try {
        return await task;
    }
    finally {
        sessions.opening.delete(task);
    }
}
export async function pauseSessionOpening(host) {
    const sessions = state(host);
    sessions.paused = true;
    await Promise.allSettled(sessions.opening);
}
export function resumeSessionOpening(host) {
    state(host).paused = false;
}

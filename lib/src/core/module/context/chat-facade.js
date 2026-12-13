const HUB_METHODS = [
    'sessions',
    'chatOfSession',
    'turnDirectFromOwner',
    'personaOf',
    'lastTextOf',
    'modelFor',
    'markSlowNotice',
    'recentFiles',
    'inspectRecentImage',
    'recentMedia',
    'recentImages',
    'referenceImage',
    'stickerElement',
    'filterHistory',
    'deliver',
    'sendText',
    'sendSegments',
    'sendImage',
    'sendFile',
    'sendSticker',
    'checkSendableFile',
    'runSystemTurn',
    'remountAll',
    'runTurnInChat',
    'noteSaid',
    'logChat',
    'forgetChatLog',
    'deleteChatLog',
    'resetPersonChat',
    'chatLogDays',
    'chatLogOf',
    'resetChat',
    'joinTopic',
    'leaveTopic',
];
export function createChatFacade(core) {
    const hub = () => core.hub ?? {};
    const mutes = () => core.mutes?.();
    const call = (name) => (...args) => {
        const fn = hub()[name];
        return typeof fn === 'function' ? fn(...args) : undefined;
    };
    const facade = {
        ...Object.fromEntries(HUB_METHODS.map((name) => [name, call(name)])),
        speakersOf: (sessionId) => hub().speakersOf?.(sessionId) ?? [],
        turnSenders: (sessionId) => hub().turnSenders?.(sessionId) ?? [],
        get available() {
            return Boolean(core.hub);
        },
        get lastOwnerChatAt() {
            return Number(hub().lastOwnerChatAt) || 0;
        },
        get lastBotToOwner() {
            return hub().lastBotToOwner ?? { at: 0, text: '' };
        },
        stats: () => hub().stats?.() ?? {},
        chatLogRevision: () => hub().chatLogRevision?.() ?? 0,
        lastPrivateAt: (userId) => Number(hub().lastPrivateAt?.(userId)) || 0,
        memoryResetAt: (userId, account) => Number(hub().memoryResetAt?.(userId, account)) || 0,
        chatCooldown: (room) => hub().chatCooldown?.(room) ?? null,
        systemSessionCooldown: (key, options) => hub().systemSessionCooldown?.(key, options) ?? null,
        transcribe: (element) => call('localTranscribe')(element),
        owner: () => String(core.identity?.owner?.() || ''),
        modules: {
            dir: () => {
                try {
                    return String(core.modules?.dir?.() ?? core.modules?.dir ?? '');
                }
                catch {
                    return '';
                }
            },
            status: () => {
                try {
                    return core.modules?.status?.() ?? [];
                }
                catch {
                    return [];
                }
            },
        },
        connections: () => core.adapters?.connections?.() ?? [],
        canReadMedia: (bot, draft) => core.canReadMedia ? core.canReadMedia(bot, draft) !== false : true,
        muted: (room) => {
            try {
                return Boolean(mutes()?.muted(room));
            }
            catch {
                return false;
            }
        },
        mutedUntil: (room) => mutes()?.until?.(room),
        persona: {
            current: () => {
                try {
                    return String(core.personas?.current?.() || '');
                }
                catch {
                    return '';
                }
            },
            look: (sessionId) => core.personas?.look?.(sessionId) ?? { image: null, references: [], appearance: '' },
        },
    };
    return facade;
}

import type { KeyPools } from '../state/key-pool.ts';
import type { PersonaBinding } from '../../../persona/bindings.ts';
import type { BotOverrideTable } from '../bot-overrides.ts';
import type { CommandOverrideConfig } from '../../../types/plugin/pipeline.ts';
import type { PluginFilterConfig } from '../../module/filter.ts';
export interface BaseUrlOption {
    name: string;
    url: string;
}
export interface ImageFallback {
    id: string;
    provider: string;
    baseUrl: string;
    apiKey: string;
    apiKeySet?: boolean;
    model: string;
}
export interface ImageCustomParam {
    key: string;
    value: string;
}
export type TabPrefs = Record<string, unknown>;
export interface ModuleSwitch {
    removed?: boolean;
    enabled?: boolean;
    baseEnabled?: boolean;
    baseDisabled?: boolean;
    baseCreationId?: string;
    instanceBotIds?: string[];
    legacyOneBotInstances?: string[];
    useBuiltin?: boolean;
    forkedFrom?: string;
}
export type ModuleSwitchTable = Record<string, ModuleSwitch>;
export type ModuleSettings = Record<string, Record<string, unknown>>;
export interface NoticeWorkspace {
    approval?: boolean;
    question?: boolean;
}
export declare const DEFAULTS: {
    github: {
        proxyEnabled: boolean;
        proxies: string[];
    };
    consoleNetwork: {
        host: string;
    };
    enabled: boolean;
    debug: boolean;
    communityMigrated: Record<string, string>;
    approvalNotify: boolean;
    notice: {
        enabled: boolean;
        approval: boolean;
        question: boolean;
        windowSec: number;
        workspaces: Record<string, NoticeWorkspace>;
    };
    approvalViaChat: boolean;
    approvalTimeoutSec: number;
    whitelistLevel: "off" | "owner";
    capabilityAllow: {
        image: string[];
        song: string[];
        video: string[];
    };
    commandAllow: Record<string, string[]>;
    commands: Record<string, CommandOverrideConfig>;
    pluginFilters: Record<string, PluginFilterConfig>;
    longTasks: boolean;
    subagentBackground: boolean;
    workspaceDir: string;
    media: {
        maxImages: number;
    };
    files: {
        enabled: boolean;
        maxMB: number;
        imageByPath: boolean;
        dirs: string[];
    };
    security: {
        dangerConfirm: boolean;
        ssrfMode: string;
        lanFileDirectory: string;
    };
    browser: {
        useDshSidebar: boolean;
        executablePath: string;
        idleMinutes: number;
        enableSearchTools: boolean;
    };
    update: {
        unstable: boolean;
    };
    modelConfirmed: boolean;
    setupGuideDismissed: boolean;
    model: {
        provider: string;
        model: string;
        reasoningEffort: string;
    };
    chatRooms: Record<string, Record<string, unknown>>;
    chatEfforts: {};
    chatModels: {
        pendingBots: Record<string, {
            provider: string;
            model: string;
            reasoningEffort?: string;
        }>;
        bots: Record<string, {
            provider: string;
            model: string;
            reasoningEffort?: string;
        }>;
        privateDefault: {
            provider: string;
            model: string;
            reasoningEffort: string;
        };
        groupDefault: {
            provider: string;
            model: string;
            reasoningEffort: string;
        };
        privates: {};
        groups: {};
    };
    imageGen: {
        enabled: boolean;
        provider: string;
        baseUrl: string;
        baseUrlOptions: BaseUrlOption[];
        apiKey: string;
        model: string;
        fallbackEnabled: boolean;
        fallbacks: ImageFallback[];
        size: string;
        shape: string;
        stylePrompt: string;
        ownerOnly: boolean;
        seeOwn: boolean;
        img2img: boolean;
        allowGif: boolean;
        galleryShown: number;
        custom: {
            method: string;
            url: string;
            bodyType: string;
            responsePath: string;
            params: ImageCustomParam[];
        };
        codex: {
            model: string;
            quality: string;
            background: string;
        };
        minimax: {
            apiKey: string;
            baseUrl: string;
            model: string;
            n: number;
            area: string;
            enhance: boolean;
        };
    };
    video: {
        provider: string;
        confirm: boolean;
        enhance: boolean;
        selfView: boolean;
        minimax: {
            apiKey: string;
            baseUrl: string;
            model: string;
            resolution: string;
            duration: number;
            ratio: string;
            pollMs: number;
        };
        custom: {
            createUrl: string;
            createMethod: string;
            headers: string;
            body: string;
            taskIdPath: string;
            queryUrl: string;
            statusPath: string;
            successValue: string;
            failValue: string;
            urlPath: string;
            pollMs: number;
        };
    };
    persona: {
        current: string;
        bindings: PersonaBinding[];
    };
    personaLook: {
        visionModel: {
            provider: string;
            model: string;
        };
    };
    group: {
        overrides: Record<string, unknown>;
        ownerTools: string;
        ownerToolsGroups: string[];
        ownerBrief: {
            enabled: boolean;
            lines: number;
            groups: string[];
        };
        proactiveEnabled: boolean;
        engagedEnabled: any;
        interjectChance: number;
        cooldownSec: number;
        maxPerHour: number;
        quietHours: number[];
        guestQuietFrom: any;
        guestQuietTo: any;
        engagedMax: number;
        burstMax: number;
        burstWindowSec: number;
        ignoreAtOthers: boolean;
        mustMaxPerHour: number;
    };
    inboundAccess: import("../../../chat/inbound/filter/global-access.ts").InboundAccess;
    voice: {
        enabled: boolean;
        engine: string;
        voxcpm: {
            apiOrigin: string;
            referenceAudio: string;
            transcript: string;
        };
        fishApiKey: string;
        fishReferenceId: string;
        cosyvoice: {
            url: string;
            mode: string;
            spkId: string;
            instruct: string;
            sampleRate: number;
        };
        gptsovits: {
            url: string;
            refAudio: string;
            promptText: string;
            promptLang: string;
            textLang: string;
        };
        http: {
            urlTemplate: string;
            method: string;
            headers: string;
            body: string;
            sampleRate: number;
            fallback: string;
        };
        volcano: {
            apiKey: string;
            resourceId: string;
            voiceType: string;
            speedRatio: number;
        };
        breeze: {
            mode: string;
            url: string;
            siteUrl: string;
            key: string;
            email: string;
            password: string;
            autoClaim: boolean;
            voiceId: string;
            model: string;
            languageCode: string;
            instructions: string;
            outputFormat: string;
            guidanceScale: number;
            timeoutMs: number;
        };
        minimax: {
            apiKey: string;
            baseUrl: string;
            voiceId: string;
            model: string;
            emotion: string;
            speed: number;
            pitch: number;
        };
        voice: string;
        rate: string;
        pitch: string;
        autoChance: number;
        autoMaxChars: number;
        asr: boolean;
        asrApi: {
            provider: string;
            baseUrl: string;
            model: string;
            apiKey: string;
            modelscopeToken: string;
            language: string;
            prefer: string;
        };
        emojiSeparate: boolean;
    };
    stickers: {
        enabled: boolean;
        receiveMode: string;
        autoChance: number;
        limitTagged: boolean;
        keywordExemption: boolean;
        react: boolean;
        reactChance: number;
        reactMaxPerHour: number;
        collect: boolean;
        collectWho: string;
        fromGroups: boolean;
        fromPrivate: boolean;
        maxPerHour: number;
        maxLibrary: number;
        maxSide: number;
        caption: boolean;
        captionModel: {
            provider: string;
            model: string;
        };
    };
    local: {
        ffmpegPath: string;
        tts: boolean;
        image: boolean;
        song: boolean;
        asr: boolean;
        video: boolean;
        videoTimeoutMin: number;
    };
    speakUp: {
        enabled: boolean;
        idleMinutes: number;
        minIntervalMinutes: number;
        maxIntervalMinutes: number;
        maxPerDay: number;
        allow: string[];
        nudge: boolean;
        accounts: Record<string, Record<string, unknown>>;
        reminderEnabled: boolean;
        reminderLimit: number;
        reminderRetry: boolean;
        awakeFrom: number;
        awakeTo: number;
    };
    mood: {
        enabled: boolean;
        halfLifeHours: number;
        base: number;
        emotions: ({
            key: "happy";
            label: "开心";
            icon: "😄";
            valence: 0.8;
            arousal: 0.8;
        } | {
            key: "warm";
            label: "亲近";
            icon: "🥰";
            valence: 0.7;
            arousal: 0.4;
        } | {
            key: "calm";
            label: "平静";
            icon: "😊";
            valence: 0.1;
            arousal: 0.3;
        } | {
            key: "down";
            label: "低落";
            icon: "😔";
            valence: -0.6;
            arousal: 0.25;
        } | {
            key: "annoyed";
            label: "烦躁";
            icon: "😠";
            valence: -0.7;
            arousal: 0.75;
        })[];
    };
    chat: {
        triggers: {
            private: boolean;
            mention: boolean;
            quote: boolean;
            name: boolean;
            poke: boolean;
        };
        seedHistory: boolean;
        seedHistoryCount: number;
        everyStep: "auto";
        dupSimilarity: number;
        rescueFromThinking: boolean;
        turnTimeoutMinutes: number;
        maxInputWaitSec: number;
        thinkingGuard: {
            enabled: boolean;
        };
        replyMarker: {
            enabled: boolean;
        };
        acpSanitize: {
            enabled: boolean;
            modelFallback: boolean;
            modelMaxChars: number;
            modelTimeoutMs: number;
        };
    };
    conversationContext: {
        enabled: boolean;
    };
    memory: {
        sharing: "off" | "owner" | "groups";
        sharedGroups: string[];
        sharedLines: number;
        adaptStyle: boolean;
        passiveGroups: string[];
        enabled: boolean;
        recallCount: number;
        recallMinRelevance: number;
        recallMode: string;
        recallTriggers: string[];
        dailyConsolidate: boolean;
        consolidateTimes: string[];
        keepChatlogDays: number;
        keepChatlogSet: boolean;
        mergeGroups: boolean;
        compress: boolean;
        compressAfterDays: number;
        instantCommands: boolean;
        groupMemory: boolean;
        searchRrf: boolean;
        profileOnlyAcquainted: boolean;
        profileFieldChars: number;
        profilePeople: number;
        profileChars: number;
        chatImpression: boolean;
        chatImpressionChars: number;
        dislikeSilence: number;
        followUp: boolean;
        shortTerm: boolean;
        shortTermHours: number;
        shortTermIdleMinutes: number;
        shortTermChars: number;
        recallHintMaxChars: number;
        gistEnabled: boolean;
        gistDays: number;
        impressionDays: number;
        gistDailyBatches: number;
        tierDays: {
            [k: string]: number;
        };
        extractIdleMinutes: number;
        extractMinLines: number;
        extractDailyBatches: number;
        capacity: {
            auto: number;
            event: number;
            diary: number;
        };
        eventExpireDays: number;
        vector: {
            enabled: boolean;
            provider: string;
            baseUrl: string;
            model: string;
            apiKey: string;
            dimensions: number;
            batchSize: number;
            queryTimeoutMs: number;
            headers: string;
        };
        rerank: {
            enabled: boolean;
            baseUrl: string;
            model: string;
            apiKey: string;
            topN: number;
            timeoutMs: number;
        };
        assoc: {
            enabled: boolean;
            minSim: number;
            limit: number;
            recall: number;
            hops: number;
            hopDecay: number;
        };
        recallTotal: number;
        tierGrow: {
            enabled: boolean;
            perDay: number;
            minHitDays: number;
            cap: number;
            assocPerHitDay: number;
            tier2: {
                hitDays: number;
                imp: number;
            };
            tier3: {
                hitDays: number;
                imp: number;
            };
        };
        retentionBase: number;
        residentMaxChars: number;
        preferPersonal: boolean;
        uiCollapsed: {
            people: boolean;
            tiers: boolean;
            vector: boolean;
            rerank: boolean;
        };
    };
    song: {
        enabled: boolean;
        root: string;
        voice: string;
        pitch: number;
        autoPitch: boolean;
        selfVoice: string;
        neteaseCookie: string;
        separatorModel: string;
        maxVoiceSec: number;
        clipStart: string;
        vocalVolume: number;
        instVolume: number;
        ownerOnly: boolean;
        keepWork: boolean;
        pypiMirror: string;
    };
    backup: {
        remote: {
            enabled: boolean;
            provider: string;
            webdav: {
                url: string;
                username: string;
                password: string;
                configOnly: boolean;
            };
            owner: string;
            repo: string;
            token: string;
            branch: string;
            time: string;
            keep: number;
            autoCreate: boolean;
            forceOverwrite: boolean;
        };
    };
    tabs: TabPrefs;
    modules: ModuleSwitchTable;
    safeMode: boolean;
    ext: ModuleSettings;
    botOverrides: BotOverrideTable;
    bridge: {
        dshTools: boolean;
        http: boolean;
        token: string;
        allowTargets: string;
    };
    permissions: import("../permissions.ts").Permissions;
    delegatedFiles: import("../permissions.ts").FileGrant[];
    commandPrefixes: Array<string | null>;
    middlewareAfterCommand: boolean;
    owners: import("../owners.ts").Owner[];
    ownerName: string;
    ownerLevel: "full" | "social" | "chat";
    allow: {
        private: string[];
        groups: string[];
    };
};
type Replace<T, U> = Omit<T, keyof U> & U;
type GroupConfig = Replace<typeof DEFAULTS.group, {
    disabledGroups?: string[];
    moduleOnlyGroups?: string[];
    crossRead?: 'off' | 'group' | 'private';
    guestQuietHours?: unknown;
}>;
type MoodConfig = Replace<typeof DEFAULTS.mood, {
    maxInjectPerDay?: number;
}>;
type ChatConfig = Replace<typeof DEFAULTS.chat, {
    everyStep: boolean | 'auto';
    dupSimilarity: number;
}>;
type MemoryConfig = Replace<typeof DEFAULTS.memory, {
    crossContext?: boolean;
    consolidateAt?: string;
    vector: Replace<typeof DEFAULTS.memory.vector, {
        mode?: string;
        modeExplicit?: boolean;
    }>;
}>;
export type AurabotConfig = Replace<typeof DEFAULTS, {
    communityMigrated: Record<string, string>;
    ownerAuthorization?: {
        scopeHash: string;
        revision: string;
    };
    group: GroupConfig;
    mood: MoodConfig;
    chat: ChatConfig;
    memory: MemoryConfig;
    voice: Replace<typeof DEFAULTS.voice, {
        keyPools?: KeyPools;
    }>;
}>;
export {};

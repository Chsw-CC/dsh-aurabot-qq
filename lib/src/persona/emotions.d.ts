type DeriveEmotionVectorOptions = Partial<Record<'vector' | 'at' | 'boost' | 'halfLifeHours' | 'now' | 'emotions', any>>;
export declare const MAX_EMOTIONS = 24;
export declare const EMOTION_KEY_RE: RegExp;
export declare const DEFAULT_EMOTIONS: readonly (Readonly<{
    key: "happy";
    label: "开心";
    icon: "😄";
    valence: 0.8;
    arousal: 0.8;
}> | Readonly<{
    key: "warm";
    label: "亲近";
    icon: "🥰";
    valence: 0.7;
    arousal: 0.4;
}> | Readonly<{
    key: "calm";
    label: "平静";
    icon: "😊";
    valence: 0.1;
    arousal: 0.3;
}> | Readonly<{
    key: "down";
    label: "低落";
    icon: "😔";
    valence: -0.6;
    arousal: 0.25;
}> | Readonly<{
    key: "annoyed";
    label: "烦躁";
    icon: "😠";
    valence: -0.7;
    arousal: 0.75;
}>)[];
export declare function defaultEmotions(): ({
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
export declare const FALLBACK_EMOTION_ICON = "\uD83D\uDCAD";
export declare function normalizeEmotions(raw: any): any[];
export declare function emotionKeys(emotions: any): Set<any>;
export declare function emotionMap(emotions: any): Map<any, any>;
export declare function emotionLabels(emotions: any): Record<string, any>;
export declare function emotionProfiles(emotions: any): Record<string, any>;
export declare function profileOf(emotions: any, key: any): {
    valence: any;
    arousal: any;
};
export declare function resolveEmotion(emotions: any, key: any): any;
export declare function normalizeEmotionVector(raw: any, emotions: any): Record<string, any>;
export declare function deriveEmotionVector({ vector, at, boost, halfLifeHours, now, emotions, }?: DeriveEmotionVectorOptions): {
    vector: Record<string, any>;
    at: any;
};
export declare function topEmotion(vector: any, emotions: any, min?: number): any;
export {};

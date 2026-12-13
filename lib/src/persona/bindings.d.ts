import type { Target, TargetType } from '../types/core/target.ts';
export interface PersonaTarget {
    platform: string;
    botId?: string;
    type?: TargetType | 'user';
    id?: string;
}
export interface PersonaBinding extends PersonaTarget {
    persona: string;
}
export declare function bindingKey(scope: PersonaTarget): string;
export declare function boundPersona(cfg: {
    persona?: {
        current?: string;
        bindings?: PersonaBinding[];
    };
}, target: Target, senderId?: string): string;

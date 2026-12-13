import type { RuntimeServices } from '../../../types/plugin/runtime-api.ts';
export declare class DynamicSchemas {
    private entries;
    forPlugin(owner: object, onDispose: (cleanup: () => void) => void): RuntimeServices['schema'];
    options(name: string, draft: Record<string, unknown>): Promise<{
        value: string | number | boolean;
        label: string;
        disabled?: boolean;
    }[]>;
}

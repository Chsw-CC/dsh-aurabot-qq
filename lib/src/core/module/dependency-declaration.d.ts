import type { Dependencies } from '../../../packages/sdk/types/context.js';
export type { Dependencies };
export declare function dependencyEntries(deps?: Dependencies): [string, {
    required: boolean;
}][];
export declare function validDependencies(value: unknown): value is Dependencies;

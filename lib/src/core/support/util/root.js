import { existsSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
function findRoot(from) {
    let current = from;
    for (;;) {
        if (existsSync(join(current, 'package.json')))
            return current;
        const parent = dirname(current);
        if (parent === current || current === parse(current).root)
            return from;
        current = parent;
    }
}
export const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));

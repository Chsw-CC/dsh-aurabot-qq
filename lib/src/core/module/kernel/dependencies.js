import { dependencyEntries } from "../dependency-declaration.js";
import { ServiceError } from "../../service/registry.js";
export function trackDependencies(services, live, errors, stop, sync, report) {
    let scheduled = false;
    const ready = (key) => {
        const error = errors.get(key)?.service;
        return error && services.has(error.service) === error.readyWhenPresent;
    };
    const off = services.onChange((name, present) => {
        if (!present) {
            for (const [key, rec] of [...live]) {
                if (!dependencyEntries(rec.def.inject).some(([id, meta]) => id === name && meta.required) ||
                    live.get(key) !== rec)
                    continue;
                stop(key, { quiet: true });
                const service = new ServiceError(name, true, `等待服务「${name}」重新上线`);
                errors.set(key, { source: rec.source, message: service.message, at: Date.now(), service });
            }
        }
        if (scheduled || ![...errors.keys()].some(ready))
            return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            const ids = new Set([...errors.keys()].filter(ready).map((key) => key.split('@')[0]));
            if (ids.size)
                void sync(ids).catch(report);
        });
    });
    return { ready, off };
}

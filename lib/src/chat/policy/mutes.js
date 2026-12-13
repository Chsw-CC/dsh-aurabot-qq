import { dataDir, readJson, writeJson } from "../../core/store/index.js";
export function createMutes() {
    const file = () => dataDir('mutes.json');
    const load = () => readJson(file(), {});
    const save = (map) => writeJson(file(), map);
    const paces = new Map();
    return {
        pace: (room) => paces.get(room),
        setPace(room, mode) {
            paces.set(room, mode);
        },
        muted(room, now = Date.now()) {
            const map = load();
            if (!(room in map))
                return false;
            if (map[room] === 0 || map[room] > now)
                return true;
            delete map[room];
            save(map);
            return false;
        },
        set(room, minutes) {
            const map = load();
            map[room] = minutes > 0 ? Date.now() + minutes * 60_000 : 0;
            save(map);
        },
        clear(room) {
            paces.delete(room);
            const map = load();
            if (!(room in map))
                return;
            delete map[room];
            save(map);
        },
        until: (room) => load()[room],
    };
}

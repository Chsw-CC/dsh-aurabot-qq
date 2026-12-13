export const CHANGELOG_URL = 'https://iirose.com/lib/php/function/changes.php';
export function parseChangelog(raw) {
    const versions = [];
    let version = '';
    let changes = [];
    let currentChange = null;
    const pushCurrentChange = () => {
        if (currentChange !== null) {
            changes.push(currentChange);
            currentChange = null;
        }
    };
    const pushVersion = () => {
        pushCurrentChange();
        if (version && changes.length > 0) {
            versions.push({ version, changes });
        }
        version = '';
        changes = [];
    };
    for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line)
            continue;
        const versionMatch = /^#?\s*(\d+)\s*$/.exec(line);
        if (versionMatch) {
            pushVersion();
            version = versionMatch[1];
            continue;
        }
        if (line.startsWith('●')) {
            pushCurrentChange();
            currentChange = line.substring(1).trim();
            continue;
        }
        if (currentChange !== null) {
            currentChange += `\n${line}`;
        }
        else if (version) {
            currentChange = line;
        }
    }
    pushVersion();
    if (versions.length === 0)
        return null;
    return {
        latest: versions[versions.length - 1].version,
        versions,
    };
}

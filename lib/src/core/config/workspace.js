import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
export const WORKSPACE_DIR = process.env.AURABOT_WORKSPACE || join(homedir(), 'Aurabot', 'chats');
export const WORKSPACE_TITLE = 'aurabot';
export const TOOL_WORKSPACE_TITLE = 'aurabot-tool';
export const workspaceDirOf = (cfg) => String(cfg?.workspaceDir || '').trim() || WORKSPACE_DIR;
const deriveToolDir = (dir) => `${resolve(dir)}-tool`;
export const TOOL_WORKSPACE_DIR = process.env.AURABOT_TOOL_WORKSPACE || deriveToolDir(WORKSPACE_DIR);
export const toolWorkspaceDirOf = (cfg) => {
    const custom = String(cfg?.workspaceDir || '').trim();
    if (!custom)
        return TOOL_WORKSPACE_DIR;
    return deriveToolDir(custom);
};
export const allWorkspaceDirsOf = (cfg) => [workspaceDirOf(cfg), toolWorkspaceDirOf(cfg)];

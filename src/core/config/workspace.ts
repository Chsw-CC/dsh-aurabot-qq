import { homedir } from 'node:os'
import { join } from 'node:path'

export const WORKSPACE_DIR = process.env.AURABOT_WORKSPACE || join(homedir(), 'Aurabot', 'chats')
export const WORKSPACE_TITLE = 'Aurabot'
export const workspaceDirOf = (cfg) => String(cfg?.workspaceDir || '').trim() || WORKSPACE_DIR

#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleSdk } from './bundle-sdk.mjs'

// A Git dependency is immutable. Workspace plugins can share the same completed build.
const root = fileURLToPath(new URL('../', import.meta.url))
const target = join(root, 'dist', 'sdk')
if (!existsSync(join(target, 'index.mjs'))) {
  await mkdir(dirname(target), { recursive: true })
  const stage = await mkdtemp(join(dirname(target), '.sdk-'))
  try {
    await bundleSdk(root, stage)
    try {
      await rename(stage, target)
      console.log('Built @aurabot/plugin-api from framework source')
    } catch (error) {
      if (!existsSync(join(target, 'index.mjs'))) throw error
    }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

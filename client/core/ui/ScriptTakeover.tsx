import React from './react.ts'
import { get } from '../api/api.ts'
import { useEffect, useState } from './react.ts'

interface LocalScript {
  slot: string
  active: boolean
  exists: boolean
  file: string
  path: string
}
export const scriptSlots = {
  voice: 'tts',
  asr: 'asr',
  imagegen: 'image',
  video: 'video',
  song: 'song',
}

export function useLocalScripts(enabled: boolean, config) {
  const [scripts, setScripts] = useState([] as LocalScript[])
  const revision = JSON.stringify(config || {})
  useEffect(() => {
    let current = true
    if (enabled)
      get('/local/status')
        .then((r) => {
          if (current) setScripts(r.list || [])
        })
        .catch(() => {
          if (current) setScripts([])
        })
    return () => {
      current = false
    }
  }, [enabled, revision])
  return scripts
}

export function ScriptTakeover({ script }: { script?: LocalScript }) {
  if (!script?.active || !script.exists) return null
  const path = script.path
    .replaceAll('\\', '/')
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    .replace(/^([A-Za-z])%3A/, '$1:')
  return (
    <span className="ab-small">
      {'当前由 '}
      <a href={'vscode://file/' + path} title={script.path}>
        {script.file}
      </a>
      {' 接管'}
    </span>
  )
}

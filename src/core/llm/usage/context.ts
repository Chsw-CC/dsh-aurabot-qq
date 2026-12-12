import { AURA_TOOL_PREFIX } from '../../../tools/index.ts'

interface RequestTool {
  name: string
  description?: string
  parameters?: unknown
}

export interface ChatRequest {
  tools?: readonly RequestTool[]
  messages?: readonly unknown[]
  system?: string
}

// Estimate text only. Never count attachment bytes or provider replay metadata.
function estimate(text: string) {
  let units = text.length
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) units++
  }
  return Math.ceil(units / 4)
}

function contentTokens(content: unknown): number {
  if (typeof content === 'string') return estimate(content)
  if (!Array.isArray(content)) return 0
  let tokens = 0
  for (const block of content) {
    if (typeof block === 'string') tokens += estimate(block)
    else if (typeof block?.text === 'string') tokens += estimate(block.text)
    else if (block?.type === 'tool-call')
      tokens += estimate(JSON.stringify({ name: block.name, arguments: block.arguments }))
  }
  return tokens
}

function measure(request: ChatRequest, registered: Set<string>) {
  let systemTokens = contentTokens(request.system)
  let messageTokens = 0
  let otherToolTokens = 0
  let toolTokens = 0
  const visible = new Set<string>()
  for (const message of request.messages || []) {
    if (!message || typeof message !== 'object' || !('content' in message)) continue
    if ('role' in message && message.role === 'system') systemTokens += contentTokens(message.content)
    else messageTokens += contentTokens(message.content)
  }
  for (const { name, description, parameters } of request.tools || []) {
    const size = estimate(JSON.stringify({ name, description, parameters }))
    if (name.startsWith(AURA_TOOL_PREFIX)) {
      visible.add(name)
      registered.add(name)
      toolTokens += size
    } else otherToolTokens += size
  }
  const inputTokens = systemTokens + messageTokens + toolTokens + otherToolTokens
  return {
    at: Date.now(),
    registered: registered.size,
    available: visible.size,
    toolTokens,
    systemTokens,
    messageTokens,
    inputTokens,
    toolShare: inputTokens ? toolTokens / inputTokens : null,
  }
}

export function createContextUsage(registeredNames: () => Iterable<string>) {
  let latest: ReturnType<typeof measure> | undefined
  return {
    observe(request: ChatRequest) {
      if (!Array.isArray(request.messages)) return
      try {
        latest = measure(request, new Set(registeredNames()))
      } catch {
        // An unfamiliar host request must never interrupt generation.
      }
    },
    latest: () => latest,
  }
}

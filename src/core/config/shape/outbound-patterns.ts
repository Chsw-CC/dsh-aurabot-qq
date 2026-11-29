const previousCredentialPattern = String.raw`\b(?:sk-[\w-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b`

const credentialPattern = String.raw`\b(?:sk-(?:apikey|[\w-]{16,})|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b`

export const defaultPatterns = [
  String.raw`\b[A-Z]:[\\/][^\s<>|]+|file:\/\/|\\\\[\w.-]+\\[^\s<>|]+`,
  String.raw`(?<![a-z0-9./_-])\/(?:Users|home|root|etc|var|tmp|opt|mnt|srv|private|Volumes|usr|run)\/[^\s<>]+`,
  credentialPattern,
  String.raw`\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|authorization)\s*["']?\s*[:=]\s*["']?(?:bearer\s+)?[\w./+=-]{8,}`,
  String.raw`-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----`,
]

// 已原样保存过整套默认值的实例也应跟随新默认；自定义的顺序和规则由用户维护。
const previousDefaultPatterns = defaultPatterns.map(pattern =>
  pattern === credentialPattern ? previousCredentialPattern : pattern)

export function usesPreviousDefaultPatterns(patterns: unknown): boolean {
  return Array.isArray(patterns) && patterns.length === previousDefaultPatterns.length
    && patterns.every((pattern, i) => pattern === previousDefaultPatterns[i])
}

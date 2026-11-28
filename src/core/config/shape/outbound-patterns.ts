export const defaultPatterns = [
  String.raw`\b[A-Z]:[\\/][^\s<>|]+|file:\/\/|\\\\[\w.-]+\\[^\s<>|]+`,
  String.raw`(?<![a-z0-9./_-])\/(?:Users|home|root|etc|var|tmp|opt|mnt|srv|private|Volumes|usr|run)\/[^\s<>]+`,
  String.raw`\b(?:sk-[\w-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b`,
  String.raw`\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|authorization)\s*["']?\s*[:=]\s*["']?(?:bearer\s+)?[\w./+=-]{8,}`,
  String.raw`-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----`,
]

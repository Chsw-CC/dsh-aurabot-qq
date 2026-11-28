import { Schema } from '../../sdk/index.ts'

export const name = '出站关键词过滤'
export const description = '发送前检查消息正文和可见附件信息，命中关键词或正则时取消发送。'
export const defaultPatterns = [
  String.raw`\b[A-Z]:[\\/][^\s<>|]+|file:\/\/|\\\\[\w.-]+\\[^\s<>|]+`,
  String.raw`(?<![a-z0-9./_-])\/(?:Users|home|root|etc|var|tmp|opt|mnt|srv|private|Volumes|usr|run)\/[^\s<>]+`,
  String.raw`\b(?:sk-[\w-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b`,
  String.raw`\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|authorization)\s*["']?\s*[:=]\s*["']?(?:bearer\s+)?[\w./+=-]{8,}`,
]
export const config = Schema.object({
  patterns: Schema.array(Schema.string().role('textarea', { rows: [1, 10] })).title('正则表达式').default(defaultPatterns).description('每项一条，忽略大小写。无效规则会暂停发送，修正并保存后恢复。'),
  keywords: Schema.array(Schema.string()).title('拦截关键词').default(['-----BEGIN PRIVATE KEY-----', '-----BEGIN OPENSSH PRIVATE KEY-----', '-----BEGIN RSA PRIVATE KEY-----']).description('需要拦截的关键词，每项填写一个'),
})

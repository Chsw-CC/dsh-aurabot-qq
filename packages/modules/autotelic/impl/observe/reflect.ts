import { writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseClock } from '../../../../../src/core/support/time/clock.ts'

type ReflectionTextOptions = Partial<Record<'lesson' | 'evidence' | 'hypothesis', any>>
type WriteReflectionOptions = Partial<Record<'lesson' | 'evidence' | 'hypothesis', any>>
type ReviewDueOptions = Partial<
  Record<'settings' | 'tasks' | 'closedToday' | 'at' | 'writtenToday', any>
>
type BuildDailyPageOptions = Partial<Record<'date' | 'tasks' | 'actionsToday' | 'hushText', any>>
type DreamDueOptions = Partial<Record<'settings' | 'at' | 'doneToday', any>>
type DistillDreamOptions = Partial<Record<'tasks' | 'auditToday' | 'modelText', any>>

const pad2 = (n) => String(n).padStart(2, '0')
export const dayKey = (at = Date.now()) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function reflectionText(task, memo: ReflectionTextOptions = {}) {
  const cut = (s, n) =>
    String(s || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, n)
  const title = cut(task.title, 30)
  const lesson = cut(memo.lesson, 45)
  const evidence = cut(memo.evidence, 45)
  const hypothesis = cut(memo.hypothesis, 90)

  const head = lesson || hypothesis || '（没写）'
  const rest = [
    lesson
      ? `依据：${evidence || hypothesis || '（没写）'}`
      : `当初想：${hypothesis || '（没写）'}`,
  ].filter((x) => !/（没写）$/.test(x) || x.length > 12)
  return `【自驱】${title}（${task.status}）：${head}${rest.length ? '。' + rest.join('。') : ''}`
}

export async function writeReflection(memory, task, memo: WriteReflectionOptions = {}, log) {
  try {
    const text = reflectionText(task, memo)
    const r = await memory?.addEvent?.({ text, tags: ['自驱', '反思'], importance: 0.45 })
    return { ok: Boolean(r?.id), text }
  } catch (error) {
    log?.debug?.('自驱：反思没写进记忆：', error?.message)
    return { ok: false, text: reflectionText(task, memo) }
  }
}

export function reviewDue({
  settings = {},
  tasks = [],
  closedToday = 0,
  at = Date.now(),
  writtenToday = false,
}: ReviewDueOptions = {}) {
  if (writtenToday) return { due: false, why: '今天已经写过' }
  const d = new Date(at)
  const hour = d.getHours()
  const reviewHour = Number(settings.dailyReviewHour)
  if (Number.isInteger(reviewHour) && hour === reviewHour)
    return { due: true, why: `到了每日一页的点儿（${reviewHour} 点）` }
  if (closedToday >= Math.max(1, Number(settings.minBatchForReview) || 3))
    return { due: true, why: `今天攒够了 ${closedToday} 件完结` }
  if (!tasks.length && !closedToday) return { due: false, why: '今天没事可评' }
  return { due: false, why: `攒件中（${closedToday}）` }
}

export function buildDailyPage({
  date = dayKey(),
  tasks = [],
  actionsToday = 0,
  hushText = '',
}: BuildDailyPageOptions = {}) {
  const done = tasks.filter((t) => ['done', 'failed', 'blocked', 'abandoned'].includes(t.status))
  const lines = [
    `# 自驱日志 · ${date}`,
    '',
    `## 今天干了什么（机械口径：以账本为准，不是我的自述）`,
    ...(done.length
      ? done.map(
          (t) =>
            `- 「${t.title}」→ ${TASK_LABEL[t.status] || t.status}${t.why ? `（${t.why}）` : ''}`,
        )
      : ['- （今天没有完结的任务）']),
    `全天动作 ${actionsToday} 次（机械计数；夜里消耗也在这行里，单列记数，不需要解释）`,
    '',
    '## 今天没敢说的',
    String(hushText || '').trim() || '（今天没什么没敢说的。）',
    '',
  ]
  return lines.join('\n')
}
const TASK_LABEL = {
  done: '办成',
  failed: '失败',
  blocked: '卡住',
  abandoned: '放弃',
  active: '还在办',
}

export function dreamDue({
  settings = {},
  at = Date.now(),
  doneToday = false,
}: DreamDueOptions = {}) {
  if (doneToday) return false
  const from = String(settings.dreamFrom || '').trim()
  const to = String(settings.dreamTo || '').trim()
  if (!from || !to) return false
  const d = new Date(at)
  const m = d.getHours() * 60 + d.getMinutes()
  const s = parseClock(from, '03:00')
  const e = parseClock(to, '05:00')
  const sm = s.hh * 60 + s.mm
  const em = e.hh * 60 + e.mm
  return sm < em ? m >= sm && m < em : m >= sm || m < em
}

export function distillDream({
  tasks = [],
  auditToday = 0,
  modelText = '',
}: DistillDreamOptions = {}) {
  const fromModel = String(modelText || '')
    .split('\n')
    .map((l) => l.trim().replace(/^[-*\d.、\s]+/, ''))
    .filter((l) => l.length >= 2)
    .slice(0, 5)
  if (fromModel.length >= 3) return fromModel
  const fallback = []

  for (const t of tasks.filter((x) => x.status === 'active').slice(0, 1)) {
    const doneN = (t.steps || []).filter((s) => s.status === 'done').length
    fallback.push(
      `「${t.title}」还在办（${doneN}/${(t.steps || []).length} 步）——下次接着它的下一步推进`,
    )
  }
  for (const t of tasks
    .filter((x) => x.status === 'blocked' || x.status === 'abandoned')
    .slice(0, 2)) {
    fallback.push(
      `「${t.title}」没办成（${t.why || '原因不明'}）——下次遇到同类任务先想清楚这一步缺什么`,
    )
  }
  for (const t of tasks.filter((x) => x.status === 'done').slice(0, 2)) {
    fallback.push(`「${t.title}」办成了——这条路子下次可以复用`)
  }
  fallback.push(`今天账上记了 ${auditToday} 条工具调用——动作不多的话，明天立项可以更挑剔一点`)
  fallback.push(
    `今天结算了 ${tasks.length} 个任务——明天照旧：攒素材、够好奇才立项、办不动就写清楚为什么`,
  )
  return fallback.slice(0, 5)
}

export function createJournal(base) {
  const dir = () => (typeof base === 'function' ? base() : base)
  const write = (sub, day, text) => {
    try {
      mkdirSync(join(dir(), sub), { recursive: true })
      writeFileSync(join(dir(), sub, `${day}.md`), text, 'utf8')
      return true
    } catch {
      return false
    }
  }
  const read = (sub, day) => {
    try {
      return readFileSync(join(dir(), sub, `${day}.md`), 'utf8')
    } catch {
      return ''
    }
  }
  const exists = (sub, day) => existsSync(join(dir(), sub, `${day}.md`))
  const list = (sub, n = 7) => {
    try {
      return readdirSync(join(dir(), sub))
        .filter((f) => f.endsWith('.md'))
        .sort()
        .slice(-n)
        .reverse()
        .map((f) => ({ day: f.replace(/\.md$/, ''), text: read(sub, f.replace(/\.md$/, '')) }))
    } catch {
      return []
    }
  }
  return { write, read, exists, list }
}

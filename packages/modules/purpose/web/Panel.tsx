import styles from './panel.css'
import { onlineOwnerTargets } from '../../../../src/core/bot/owner-targets.ts'
import {
  accountSettings,
  privateContacts,
  proactiveAccountKey,
} from '../../../../src/chat/proactive-settings.ts'
import { ownerChoices } from '../../../../client/core/ui/bot-account.ts'
import React, { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { Btn, Card, FieldSaved, Row, Select, useField } from '../../../../client/core/ui/ui.ts'
import { PACING_PRESETS, PurposeStatus } from './Activity.tsx'

export function SpeakUp({ st, draft, setDraft, toast }) {
  const more = (title, items) =>
    items.length ? (
      <Card
        title={(title || '更多设置') + '（' + items.length + ' 项）'}
        collapsible
        className="ab-fold-sub"
      >
        {items}
      </Card>
    ) : null
  const [closedReminders, setClosedReminders] = useState(() => new Set())
  const [selected, setSelected] = useState('')
  const [detail, setDetail] = useState(null)
  const targets = onlineOwnerTargets(draft.owners || [], st.connections || [])
  const choices = ownerChoices(targets, st.connections || [])
  const key = choices.some((option) => option.value === selected) ? selected : ''
  const target = key ? JSON.parse(key) : undefined
  const accountKey = target && proactiveAccountKey(target)
  const settings = target && accountSettings(draft, target)
  const savedRoot = React.useContext(FieldSaved) as Record<string, any>
  const savedSettings = target ? accountSettings(st.config, target) : undefined
  function change(settings) {
    if (!accountKey) return
    setDraft({
      ...draft,
      speakUp: {
        ...draft.speakUp,
        accounts: { ...draft.speakUp?.accounts, [accountKey]: settings },
      },
    })
  }
  const f = useField({ speakUp: settings || {} }, (patch) => change(patch.speakUp))
  const contacts = target
    ? privateContacts(draft.inboundAccess, target).filter(
        (id) =>
          !targets.some(
            (t) => t.platform === target.platform && t.botId === target.botId && t.id === id,
          ),
      )
    : []
  useEffect(() => {
    let active = true
    if (key)
      get('/panel/purpose/status?target=' + encodeURIComponent(key))
        .then((r) => {
          if (active && r.ok) setDetail({ key, purpose: r.purpose })
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [key, st])
  const current = detail?.key === key ? detail.purpose : null
  const reminders = (current?.reminders || []).filter(
    (r) => !closedReminders.has(JSON.stringify([key, r.id])),
  )
  const closeReminder = async (id) => {
    const r = await post('/purpose/reminder/close', { id, target }).catch(() => ({
      ok: false,
      message: '关闭失败',
    }))
    toast(r.message, r.ok === false ? 'err' : 'ok')
    if (r.ok) setClosedReminders((prev) => new Set(prev).add(JSON.stringify([key, id])))
  }
  const scopedSaved = target ? { ...savedRoot, speakUp: savedSettings } : savedRoot
  return (
    <FieldSaved.Provider value={scopedSaved}>
      <div className="ab-grid ab-purpose-panel">
        <style>{styles}</style>
        <Card title="联系主人的机器人">
          <Select
            ariaLabel="联系主人的机器人"
            showIdentity
            value={key}
            width="min(100%, 32rem)"
            onChange={setSelected}
            options={[{ value: '', label: '选择机器人与主人账号' }, ...choices]}
          />
          <div className="ab-flex" style={{ marginTop: 12, gap: 10, flexWrap: 'wrap' }}>
            <span className="ab-muted ab-small">
              {current
                ? '今天已联系 ' + current.count + ' 次'
                : key
                  ? '正在读取会话'
                  : '请选择机器人和主人'}
            </span>
            <Btn
              small
              disabled={!target || !st.purpose?.available || !settings.enabled}
              onClick={async () => {
                const r = await post('/panel/purpose/run', { target })
                toast(r.message, r.ok ? 'ok' : 'err')
              }}
            >
              现在就让ta来找我
            </Btn>
          </div>
        </Card>
        {target && (
          <Card
            title="联系节奏"
            className="ab-proactive-timing"
            desc="以下设置仅用于所选机器人。可套用一种节奏，再微调时间。"
          >
            <Row label="允许此账号主动私聊">{f.sw('speakUp.enabled')}</Row>
            <div className="ab-proactive-presets" role="group" aria-label="联系节奏预设">
              {PACING_PRESETS.map(({ label, ...values }) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={Object.entries(values).every(([k, v]) => settings[k] === v)}
                  onClick={() => change({ ...settings, ...values })}
                >
                  <strong>{label}</strong>
                  <small>
                    {'空闲 ' + values.idleMinutes + ' 分钟 · 每日 ' + values.maxPerDay + ' 次'}
                  </small>
                </button>
              ))}
            </div>
            <Row label="多久没聊才找你">
              {f.num('speakUp.idleMinutes', { min: 0, max: 1440 })}
              <span className="ab-muted">分钟</span>
            </Row>
            <Row label="两次之间隔" hint="在这个范围里随机">
              <span className="ab-quantity">
                {f.num('speakUp.minIntervalMinutes', { min: 5 })}分钟
              </span>
              至
              <span className="ab-quantity">
                {f.num('speakUp.maxIntervalMinutes', { min: 5 })}分钟
              </span>
            </Row>
            <Row label="每天最多" hint="每个人单独算；填 0 表示不限次数">
              {f.num('speakUp.maxPerDay', { min: 0, max: 20 })}
              <span className="ab-muted">次</span>
            </Row>
            <Row
              label="允许联系的时段"
              hint="24 点表示午夜。起止相同表示全天都可以联系。小闹钟按约定时间触发。"
            >
              <span className="ab-quantity">
                {f.num('speakUp.awakeFrom', { min: 0, max: 23 })}点
              </span>
              至
              <span className="ab-quantity">{f.num('speakUp.awakeTo', { min: 1, max: 24 })}点</span>
            </Row>
          </Card>
        )}
        {target && (
          <Card title="话题选择" collapsible defaultOpen={false}>
            <Row label="启动后等待" hint="首次安排主动私聊前的等待时间。">
              {f.num('speakUp.initialDelayMinutes', { min: 1, max: 720 })}分钟
            </Row>
            <Row label="最少素材数">{f.num('speakUp.minMaterials', { min: 0, max: 20 })}</Row>
            <Row label="候选话题数">{f.num('speakUp.maxCandidates', { min: 3, max: 10 })}</Row>
          </Card>
        )}
        {target && (
          <Card title="找谁" desc="主人以外，还可以主动联系这个机器人私聊白名单中的用户。">
            {contacts.length ? (
              <div className="ab-proactive-contacts">
                {contacts.map((id) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={settings.allow.includes(id)}
                      onChange={(e) =>
                        change({
                          ...settings,
                          allow: e.target.checked
                            ? [...settings.allow, id]
                            : settings.allow.filter((person) => person !== id),
                        })
                      }
                    />
                    {id}
                  </label>
                ))}
              </div>
            ) : (
              <span className="ab-muted">暂无可选联系人。请先在私聊白名单添加具体用户。</span>
            )}
          </Card>
        )}
        {target && (
          <Card
            title="小闹钟与追问"
            desc="她自己在对话里定的一次性提醒；到点会触发主动搭话，让她按当时说好的内容来找你。过期或触发成功后会自动消失。"
          >
            <Row
              label="她的小闹钟"
              hint="明确预约会在到点时直接发给你；机器人自己安排的跟进，可以到时再决定是否开口。"
            >
              {f.sw('speakUp.reminderEnabled')}
            </Row>
            <Row
              label="轻声追问"
              hint="机器人问了你一句，15～40 分钟内未收到回复时，可以在这个私聊追问一次。"
            >
              {f.sw('speakUp.nudge')}
            </Row>
            <Row label="最多保留" hint="未过期、未关闭的提醒；最多 10 条">
              {f.num('speakUp.reminderLimit', { min: 1, max: 10 })}
              <span className="ab-muted">条</span>
            </Row>
            {more('更多设置', [
              <Row
                key="rr"
                label="触发失败时保留提醒"
                hint="网络波动或模型调用失败时保留 15 分钟，每 5 分钟重试一次；关掉则失败即丢弃"
              >
                {f.sw('speakUp.reminderRetry')}
              </Row>,
            ])}
            {reminders.length ? (
              <div style={{ marginTop: 10 }}>
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className="ab-flex"
                    style={{
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: '9px 0',
                      borderTop: '1px solid var(--ab-line)',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>{r.atText}</b> · {r.delivery === 'fixed' ? '预约提醒' : '自主跟进'}
                      <div
                        className="ab-small"
                        style={{ marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                      >
                        {r.note}
                      </div>
                    </div>
                    <Btn small kind="ghost" onClick={() => closeReminder(r.id)}>
                      关闭
                    </Btn>
                  </div>
                ))}
              </div>
            ) : (
              <div className="ab-muted ab-small" style={{ marginTop: 10 }}>
                还没有待触发的小闹钟。
              </div>
            )}
          </Card>
        )}
        {target && st.purpose?.available && (
          <PurposeStatus key={key} target={target} toast={toast} />
        )}
      </div>
    </FieldSaved.Provider>
  )
}

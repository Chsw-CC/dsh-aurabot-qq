import React from '../../core/ui/react.ts'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import { SchemaField } from '../system/schema-field.ts'
import { SettingsAssistant } from './SettingsAssistant.tsx'
import { GlobalModel } from '../../../packages/modules/llm/web/client.ts'
import { useState, useEffect } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { getPath, setPath } from '../../core/ui/format.ts'
import { Btn, Card, Choices, Row, Select, Switch, cx, useField } from '../../core/ui/ui.ts'
import styles from './panel.css'
const prefixField = Schema.array(Schema.object({ prefix: Schema.string().title('指令前缀（空白为无前缀）') }))
  .default([{ prefix: '' }, { prefix: '/' }])
  .role('table')
  .toField('commandPrefixes')

function OwnersField({ draft, setDraft, go }) {
  const rows = draft.owners || []
  return (
    <div className="ab-grid">
      {rows.map((row, i) => (
        <div key={i} className="ab-flex">
          <span>
            {[row.platform, row.botId, row.userId, row.role === 4 ? '管理员' : '拥有者']
              .filter(Boolean)
              .join(' · ')}
          </span>
          <Btn
            small
            onClick={() =>
              setDraft(
                setPath(
                  draft,
                  'owners',
                  rows.filter((_, j) => j !== i),
                ),
              )
            }
          >
            移除
          </Btn>
        </div>
      ))}
      <Btn small onClick={() => go('bots')}>
        通过机器人私聊验证绑定
      </Btn>
    </div>
  )
}

function ResetData({ toast }) {
  const [pending, setPending] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [backup, setBackup] = useState(true)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    get('/data/reset')
      .then((r) => setPending(Boolean(r.pending)))
      .catch(() => toast('读取数据重置状态失败', 'err'))
  }, [])
  const submit = async (cancel) => {
    setBusy(true)
    try {
      const r = await post(
        '/data/reset',
        cancel ? { cancel: true } : { backup, confirmation: pending ? '重置全部数据' : text },
      )
      if (!r.ok) return toast(r.message, 'err')
      setPending(r.pending)
      setConfirming(false)
      setText('')
      if (r.restarting) {
        sessionStorage.setItem('aurabot.reset-boot', r.bootId)
        setRestarting(true)
        window.dispatchEvent(new Event('aurabot:reset'))
      }
      toast(
        r.restarting
          ? '正在重置并重新加载 AuraBot'
          : r.pending
            ? '已预约重置，等待宿主重新加载插件'
            : '已取消重置',
        'ok',
      )
    } catch {
      toast('重置请求失败，请刷新后查看状态', 'err')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card
      title="重置全部数据"
      desc="先归档 AuraBot 创建的所有 Harness 会话，再清除账号、配置、市场插件和聊天记录，最后重新加载 AuraBot。"
    >
      {restarting ? (
        <p role="status">正在重新加载，完成后将返回概览…</p>
      ) : pending ? (
        <Row label="有一条待执行的重置请求">
          <Btn disabled={busy} onClick={() => submit(false)}>
            重置并重新加载
          </Btn>
          <Btn disabled={busy} onClick={() => submit(true)}>
            取消重置
          </Btn>
        </Row>
      ) : confirming ? (
        <Row label="输入「重置全部数据」以确认">
          <label>
            <input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} />
            保留重置前的数据备份
          </label>
          <input
            className="ab-input"
            autoFocus
            aria-label="重置确认文字"
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-empty={(text ?? '') === '' || undefined}
          />
          <Btn
            kind="ghost"
            onClick={() => {
              setConfirming(false)
              setText('')
            }}
          >
            取消
          </Btn>
          <Btn kind="danger" disabled={busy || text !== '重置全部数据'} onClick={() => submit(false)}>
            {busy ? '正在归档会话…' : '确认重置'}
          </Btn>
        </Row>
      ) : (
        <Btn kind="danger" onClick={() => setConfirming(true)}>
          重置全部数据
        </Btn>
      )}
    </Card>
  )
}

function SettingsTree() {
  const [snapshot, setSnapshot] = useState(null)
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (!opened) return
    let active = true
    get('/panel/settings-tree').then((result) => {
      if (active) setSnapshot(result)
    })
    return () => {
      active = false
    }
  }, [opened])
  function branch(label, value) {
    if (!value || typeof value !== 'object')
      return <div key={label}>{label + ' · ' + String(value ?? '—')}</div>
    return (
      <details key={label}>
        <summary>{label}</summary>
        <div className="ab-global-tree-entry">{Object.entries(value).map(([k, v]) => branch(k, v))}</div>
      </details>
    )
  }
  return (
    <Card title="配置总表">
      <details onToggle={(e) => setOpened(e.currentTarget.open)}>
        <summary>查看已保存的配置</summary>
        {opened &&
          (snapshot?.ok
            ? [
                branch('全局设置', snapshot.global),
                ...Object.entries(snapshot.plugins).map(([id, plugin]: [string, any]) =>
                  branch(plugin.name + ' · ' + id, {
                    开关: plugin.state,
                    框架配置: plugin.sections,
                    插件配置: plugin.settings,
                  }),
                ),
              ]
            : snapshot?.message || '正在读取…')}
      </details>
    </Card>
  )
}

function GlobalAccess({ st, draft, setDraft, toast, save, go, reloadAccounts }) {
  const [network, setNetwork] = useState(null)
  useEffect(() => {
    get('/panel/console-addresses').then(setNetwork)
  }, [])
  const f = useField(draft, setDraft)
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      <SettingsAssistant st={st} toast={toast} refresh={reloadAccounts} />
      <SettingsTree />
      <Card title="文件下载">
        <Row label="单个文件下载上限" hint="聊天附件与插件通过框架下载的文件共用此上限。">
          {f.num('security.downloadMaxMB', { min: 1, max: 2048 })}
          <span className="ab-muted">{' MB'}</span>
        </Row>
      </Card>
      <GlobalModel st={st} draft={draft} setDraft={setDraft} toast={toast} save={save} go={go} />
      <Card title="网络访问" desc="DSH 管理控制台监听。下方选择用于 AuraBot 内网管理和跟随该设置的插件服务。">
        <Row label="DSH 监听地址">
          {network?.host ? network.host + ':' + network.port : window.location.host}
        </Row>
        <Row label="AuraBot 服务地址">
          <Select
            value={draft.consoleNetwork?.host || '127.0.0.1'}
            options={network?.options || [{ value: '127.0.0.1', label: '仅本机 · 127.0.0.1' }]}
            onChange={(host) => setDraft(setPath(draft, 'consoleNetwork.host', host))}
          />
        </Row>
      </Card>
      <Card title="主人" desc="绑定平台机器人与主人账号。">
        <Row label="主人">
          <OwnersField draft={draft} setDraft={setDraft} go={go} />
        </Row>
      </Card>
      <Card title="称呼与指令">
        <Row label="指令前缀">
          <SchemaField
            field={prefixField}
            value={draft.commandPrefixes.map((prefix) => ({ prefix: prefix ?? '' }))}
            onChange={(rows) =>
              setDraft(
                setPath(
                  draft,
                  'commandPrefixes',
                  Array.isArray(rows) ? rows.map((row) => row.prefix || null) : draft.commandPrefixes,
                ),
              )
            }
          />
        </Row>
        <Row label="群聊唤醒词" hint="每行一个称呼，所有平台共用。留空可关闭按称呼唤醒。">
          {f.list('wakeWords', { placeholder: '主人' })}
        </Row>
        <Row label="ta怎么称呼你">{f.text('ownerName', { placeholder: '主人' })}</Row>
      </Card>
      <Card title="主人授权">
        <Row label="主人私聊的权限" hint="仅作用于主人私聊。群聊权限在「聊天」中配置。">
          <div style={{ width: '100%' }}>
            <Choices
              value={draft.ownerLevel}
              onChange={(v) => setDraft(setPath(draft, 'ownerLevel', v))}
              options={[
                { value: 'full', label: '完整', desc: '允许查文件、运行命令和上网查询' },
                { value: 'social', label: '受限', desc: '只有发表情、发动态这类平台工具，碰不到电脑' },
                { value: 'chat', label: '纯聊天', desc: '什么工具都没有，只聊天' },
              ]}
            />
            <div className="ab-muted ab-small" style={{ marginTop: 8 }}>
              切换后开启新会话。旧会话可从侧栏查看。
            </div>
          </div>
        </Row>
      </Card>
      <Card title="待办通知">
        <Row label="上报给主人" hint="会话等待授权或选择时，私聊提醒主人。">
          {f.sw('notice.enabled')}
        </Row>
        <Row label="要授权时提醒" hint="工具卡住、等你点批准的时候。">
          {f.sw('notice.approval')}
        </Row>
        <Row label="要选选项时提醒" hint="需要你选东西的时候。">
          {f.sw('notice.question')}
        </Row>
        <Row label="合并等待（秒）" hint="连着来几件事时先攒一会儿再提醒，免得刷屏。默认 8。">
          <input
            className={cx('ab-input', 'sm')}
            defaultValue={getPath(draft, 'notice.windowSec') ?? ''}
            placeholder="8"
            inputMode="numeric"
            onChange={(e) => setDraft(setPath(draft, 'notice.windowSec', e.target.value))}
          />
          <span className="ab-muted">{' 秒'}</span>
        </Row>
        <Row
          label="在聊天里批准"
          hint="回复「确认」批准这一次、回复「取消」拒绝；超时按不批。只认你的私聊回复，DSH 也能同时点。"
        >
          {f.sw('approvalViaChat')}
        </Row>
        <Row label="等多久算超时（秒）" hint="在聊天里等你回复的时长，默认 300（5 分钟）。">
          {f.num('approvalTimeoutSec', { min: 30, max: 1800 })}
          <span className="ab-muted">{' 秒'}</span>
        </Row>
      </Card>
      <Card title="任务执行">
        <Row
          label="长任务模式"
          hint="只在「完整」权限下生效。打开后ta能把命令放到后台跑、跑完自动回来告诉你，也能设定时任务；工具多一点，回话会稍慢。切换后同样换新会话。"
        >
          <Choices
            value={draft.longTasks ? 'on' : 'off'}
            onChange={(v) => setDraft(setPath(draft, 'longTasks', v === 'on'))}
            options={[
              { value: 'off', label: '关', desc: '工具少一点，回话快一点' },
              { value: 'on', label: '开', desc: '干长活时能接着聊（默认）' },
            ]}
          />
        </Row>
        <Row
          label="后台子智能体"
          hint="默认关。关着时只有你本人最近 5 分钟内说过话，模块才被允许派子智能体（拿本机命令/文件能力干活动）；打开后，定时任务这类没人应答的后台流程也能派——等于把这份能力也交给后台。"
        >
          <Choices
            value={draft.subagentBackground ? 'on' : 'off'}
            onChange={(v) => setDraft(setPath(draft, 'subagentBackground', v === 'on'))}
            options={[
              { value: 'off', label: '关', desc: '后台任务不派子智能体（默认）' },
              { value: 'on', label: '开', desc: '后台任务也可以派子智能体' },
            ]}
          />
        </Row>
      </Card>
      <WhitelistLevel draft={draft} setDraft={setDraft} />
      <ResetData toast={toast} />
    </div>
  )
}

function WhitelistLevel({ draft, setDraft }) {
  return (
    <Card
      title="名单管理"
      desc="只有 5 级主人可以在已放行的私聊和群聊中管理当前机器人的白名单和黑名单。授权管理员与放行私聊分别生效。"
    >
      <Row label="允许主人通过聊天管理名单">
        <Switch
          title="通过聊天管理名单"
          on={draft.whitelistLevel !== 'off'}
          onChange={(on) => setDraft(setPath(draft, 'whitelistLevel', on ? 'owner' : 'off'))}
        />
      </Row>
    </Card>
  )
}

/** 聊天里的主人命令一览。 */

export { GlobalAccess, WhitelistLevel }

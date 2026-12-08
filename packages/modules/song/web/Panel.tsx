import styles from './panel.css'
import { confirmAction } from '../../../../client/core/ui/dialog.ts'
import React, {
  useState,
  useEffect,
  Fragment,
} from '../../../../client/core/ui/react.ts'
import { API, get, post } from '../../../../client/core/api/api.ts'
import {
  fmtBytes,
  fmtDur,
  setPath,
  timeAgo,
} from '../../../../client/core/ui/format.ts'
import {
  Btn,
  Card,
  Empty,
  Row,
  Select,
  cx,
  useField,
} from '../../../../client/core/ui/ui.ts'

const FALLBACK_SONG_STATUS = {
  offline: true,
  ok: false,
  ready: false,
  enabled: false,
  message: '翻唱插件尚未启动，配置项可先修改并保存；启用插件后将自动检测本地环境与音色。',
  root: '',
  defaultRoot: '',
  parts: {},
  voices: [],
  targets: [],
  separatorLinks: [],
  install: { running: false, ok: null, message: '', log: [], steps: [], stepIndex: 0 },
  current: null,
  queue: [],
  history: [],
}

function RootPicker({ draft, setDraft, s }) {
  const val = draft.song.root || ''
  const cur = val || s.defaultRoot
  const [drives, setDrives] = useState([])
  const [chk, setChk] = useState(null)
  useEffect(() => {
    if (s.offline) return
    get('/song/drives')
      .then((r) => setDrives(r?.list || []))
      .catch(() => {})
  }, [s.offline])
  useEffect(() => {
    if (s.offline || !cur) {
      setChk(null)
      return
    }
    const t = setTimeout(
      () =>
        get('/song/root/check?path=' + encodeURIComponent(cur))
          .then(setChk)
          .catch(() => {}),
      300,
    )
    return () => clearTimeout(t)
  }, [cur, s.offline])
  const pick = (root) =>
    setDraft(setPath(draft, 'song.root', root === s.defaultRoot ? '' : root))
  return (
    <div className="song-path">
      <div className="ab-drives">
        <button
          type="button"
          className={cx('ab-drive', !val && 'on')}
          onClick={() => pick(s.defaultRoot)}
        >
          <b>默认位置</b>
          <small>{s.defaultRoot}</small>
        </button>
        {drives.map((d) => (
          <button
            key={d.drive}
            type="button"
            className={cx(
              'ab-drive',
              val.toLowerCase() === d.root.toLowerCase() && 'on',
              d.freeGB < 10 && 'low',
            )}
            onClick={() => pick(d.root)}
          >
            <b>{d.drive + ' 盘'}</b>
            <small>
              {'剩 ' + d.freeGB + ' GB / 共 ' + Math.round(d.totalGB) + ' GB'}
            </small>
            <span className="bar">
              <i
                style={{
                  width: Math.round((1 - d.freeGB / d.totalGB) * 100) + '%',
                }}
              />
            </span>
          </button>
        ))}
      </div>
      <input
        className="ab-input wide song-options"
        value={val}
        data-empty={val == null || val === '' || undefined}
        placeholder={'或者自己填路径，留空 = 默认位置（' + s.defaultRoot + '）'}
        onChange={(e) => setDraft(setPath(draft, 'song.root', e.target.value))}
      />
      {chk ? (
        <div
          className="ab-small"
          data-path-status={!chk.ok || chk.warn ? 'warn' : 'ready'}
        >
          {!chk.ok
            ? chk.message
            : [
                '装在 ' + cur,
                chk.freeGB !== null ? '这个盘还剩 ' + chk.freeGB + ' GB' : '',
                chk.warn,
              ]
                .filter(Boolean)
                .join('；')}
        </div>
      ) : null}
      {val && val !== s.root && s.voices.length ? (
        <div className="ab-muted ab-small song-caption">
          换位置后，已导入的音色要重新导入（或把原来的 models 文件夹搬过去）
        </div>
      ) : null}
    </div>
  )
}

/** 安装进度：步骤条 + 当前这一步的用时、预计、下载量和网速，一看就知道没卡住。 */

function InstallProgress({ inst }) {
  const pr = inst.progress
  const now = Date.now()
  const steps = inst.steps || []
  return (
    <div className="ab-install">
      <div className="ab-install-steps">
        {steps.map((name, i) => (
          <div
            key={i}
            className={cx(
              'st',
              i < inst.stepIndex && 'done',
              i === inst.stepIndex && 'on',
            )}
            title={name}
          >
            <i>{i < inst.stepIndex ? '✓' : i + 1}</i>
            <span>{name.replace(/（.*?）/g, '')}</span>
          </div>
        ))}
      </div>
      <div className="ab-flex song-step">
        <i className="ab-spin" />
        <b>
          {'第 ' +
            (inst.stepIndex + 1) +
            ' / ' +
            steps.length +
            ' 步：' +
            inst.step}
        </b>
        <div className="ab-spacer" />
        <span className="ab-muted ab-small">
          {'这一步 ' +
            fmtDur(now - inst.stepAt) +
            ' · 总共 ' +
            fmtDur(now - inst.startedAt)}
        </span>
      </div>
      {inst.stepHint ? (
        <div className="ab-muted ab-small song-caption">
          {'预计：' + inst.stepHint}
        </div>
      ) : null}
      {pr && pr.kind === 'download' ? (
        <div className="ab-install-dl">
          <div>
            <small>已下载</small>
            <b>{fmtBytes(pr.done)}</b>
          </div>
          <div>
            <small>当前网速</small>
            <b data-slow={pr.speed < 20 * 1024 || undefined}>
              {fmtBytes(pr.speed) + '/s'}
            </b>
          </div>
          {pr.speed < 20 * 1024 ? (
            <div className="ab-small song-warning">
              很慢的话：打开「用国内镜像下载」后重新点安装（已下好的不会重下），或者开着代理
            </div>
          ) : null}
        </div>
      ) : null}
      {pr && pr.kind === 'file' && pr.total ? (
        <div className="song-section">
          <div className="ab-flex ab-small">
            <span>{pr.name}</span>
            <div className="ab-spacer" />
            <span>
              {fmtBytes(pr.done) +
                ' / ' +
                fmtBytes(pr.total) +
                '（' +
                Math.round((pr.done / pr.total) * 100) +
                '%）'}
            </span>
          </div>
          <div className="ab-mood song-detail">
            <i
              style={{ width: Math.round((pr.done / pr.total) * 100) + '%' }}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

const SONG_PARTS = [
  ['python', '宿主 Python', '由 Python 服务检测'],
  ['venv', '翻唱虚拟环境', 'Python 3.12 · 运行翻唱工具'],
  ['applio', 'Applio', 'RVC 音色转换引擎'],
  ['separator', '人声分离', '拆分人声和伴奏'],
  ['ffmpeg', 'FFmpeg', '由 FFmpeg 服务提供混音与编码'],
  ['weights', '预训练文件', '提取音高和音色特征'],
  ['separatorModel', '人声分离模型', '识别人声轨道'],
]

function PartRow({ name, description, ready, pending = '待安装' }) {
  return (
    <li className="ab-song-part">
      <div>
        <b>{name}</b>
        <small>{description}</small>
      </div>
      <span className={cx('ab-part-state', ready && 'ready')}>
        {ready ? '✓ 已就绪' : pending}
      </span>
    </li>
  )
}

function Song({ st, draft: rootDraft, setDraft: saveDraft, toast, go }) {
  const saved = { ...st.config.song, ...st.config.ext?.song }
  const song = { ...rootDraft.song, ...rootDraft.ext?.song }
  const draft = { song }
  const setDraft = (next) => {
    const patch = Object.fromEntries(
      Object.keys(next.song)
        .filter((key) => next.song[key] !== song[key])
        .map((key) => [key, next.song[key]]),
    )
    saveDraft({
      ...rootDraft,
      ext: { ...rootDraft.ext, song: { ...rootDraft.ext?.song, ...patch } },
    })
  }
  const [recipient, setRecipient] = useState('')

  const f = useField(draft, setDraft)
  const songMod = (st.modules || []).find((m) => m.id === 'song')
  const songRunning = Boolean(songMod?.running)
  const [s, setS] = useState(() => st.song || null)
  const [loading, setLoading] = useState(() => !st.song)
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const [pitch, setPitch] = useState(saved.pitch || 0)
  const [startSec, setStartSec] = useState('')
  const [durationSec, setDurationSec] = useState('')
  const [acct, setAcct] = useState(null)
  const load = () =>
    get('/song/status')
      .then((r) => {
        if (r && r.ok) {
          setS(r)
        } else {
          setS((prev) =>
            prev && !prev.offline && songRunning
              ? prev
              : {
                  ...FALLBACK_SONG_STATUS,
                  message: songRunning
                    ? r?.message || '暂时无法读取翻唱状态，请点击重试。'
                    : '翻唱插件当前未启用，配置项可先修改并保存；启用后将自动加载本地安装与音色状态。',
                },
          )
        }
      })
      .catch(() => {
        setS((prev) =>
          prev && !prev.offline && songRunning
            ? prev
            : {
                ...FALLBACK_SONG_STATUS,
                message: songRunning
                  ? '暂时无法连接翻唱状态接口，请点击重试。'
                  : '翻唱插件当前未启用，配置项可先修改并保存；启用后将自动加载本地安装与音色状态。',
              },
        )
      })
      .finally(() => setLoading(false))
  // 安装中 / 正在唱的时候每 3 秒刷新一次进度
  useEffect(() => {
    load()
    const busy = s && !s.offline && (s.install?.running || s.current || s.queue?.length)
    if (!busy) return
    const t = window.setInterval(load, 3000)
    return () => clearInterval(t)
  }, [songRunning, s && s.install?.running, s && Boolean(s.current), s && s.queue?.length])
  if (!s && loading) return <Empty icon="⏳" text="加载中…" />
  const status = s || FALLBACK_SONG_STATUS
  const search = async () => {
    if (!q.trim()) return
    setFound(null)
    const r = await get('/song/search?q=' + encodeURIComponent(q))
    setFound(r.list || [])
    if (!r.ok) toast(r.message, 'err')
  }
  const targets = (status.targets || []).map((t) => ({
    value: JSON.stringify(t),
    label: t.platform + ' · ' + t.botId + ' → ' + t.id,
  }))
  const selected = targets.some((row) => row.value === recipient)
    ? recipient
    : targets.length === 1
      ? targets[0].value
      : ''
  const validSegment =
    (startSec === '' ||
      (Number.isSafeInteger(Number(startSec)) &&
        Number(startSec) >= 0 &&
        Number(startSec) <= 86400)) &&
    (durationSec === '' ||
      (Number.isSafeInteger(Number(durationSec)) &&
        Number(durationSec) > 0 &&
        Number(durationSec) <= saved.maxVoiceSec))
  const sing = async (song) => {
    if (!validSegment || !selected) return
    const r = await post('/song/request', {
      target: JSON.parse(selected),
      songId: song.id,
      song: song.name,
      pitch,
      ...(startSec !== '' ? { startSec: Number(startSec) } : {}),
      ...(durationSec !== '' ? { durationSec: Number(durationSec) } : {}),
    })
    toast(r.message, r.ok ? 'ok' : 'err')
    load()
  }
  const voices = (status.voices || []).map((v) => ({
    value: v.id,
    label: v.id,
    desc: v.hasIndex ? '带 .index' : '',
  }))
  return (
    <div className="ab-grid ab-song-panel">
      <style>{styles}</style>
      <Card
        title="翻唱"
        right={f.sw('song.enabled')}
        desc="让ta用自己的声音唱歌：点歌 → 从网易云下载 → 分离人声和伴奏 → 用 RVC 换成ta的声音 → 混音 → 发语音条。支持语音的平台可以直接点歌。开启插件指令后，也可使用 /sing 歌名。"
      >
        <div className={cx('ab-note', status.ready ? '' : 'warn')}>
          <div className="ab-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span>{status.message}</span>
            {status.offline ? (
              <Btn small kind="ghost" onClick={load}>
                重新检测
              </Btn>
            ) : null}
          </div>
        </div>
        <ul className="ab-song-parts" aria-label="安装部件">
          {SONG_PARTS.map(([key, name, description]) => (
            <PartRow
              key={key}
              name={name}
              description={description}
              ready={Boolean(status.parts?.[key])}
              pending={key === 'python' || key === 'ffmpeg' ? '未就绪' : '待安装'}
            />
          ))}
          <PartRow
            name="音色模型"
            description={
              status.voices.length
                ? status.voices.map((v) => v.id).join('、')
                : '可在下方导入音色'
            }
            ready={status.voices.length > 0}
            pending="待导入"
          />
        </ul>
        {status.install?.running ? null : (
          <div className="song-step">
            <Row
              label="装到哪里"
              hint="装完约 8 GB，音色模型也放这里。改了要先保存设置再点安装"
            >
              <RootPicker draft={draft} setDraft={setDraft} s={status} />
            </Row>
            <Row
              label="下载源"
              hint="自动：安装前先测一下，官方源慢就用国内镜像（阿里云 / 南京大学 / npmmirror）"
            >
              <Select
                value={draft.song.pypiMirror || 'auto'}
                width={220}
                onChange={(v) => setDraft(setPath(draft, 'song.pypiMirror', v))}
                options={[
                  { value: 'auto', label: '自动（推荐）' },
                  { value: 'cn', label: '一直用国内镜像' },
                  { value: 'off', label: '只用官方源' },
                ]}
              />
            </Row>
          </div>
        )}
        <div className="ab-song-install-actions">
          <Btn
            kind="primary"
            small
            disabled={
              status.offline ||
              status.install?.running ||
              (draft.song.root || '') !== (saved.root || '')
            }
            onClick={async () => {
              const r = await post('/song/install')
              toast(r.message)
              setTimeout(load, 800)
            }}
          >
            {status.install?.running ? (
              <Fragment>
                <i className="ab-spin" />
                {' 正在安装…'}
              </Fragment>
            ) : Object.keys(status.parts || {}).length && Object.values(status.parts).every(Boolean) ? (
              '重新检查 / 修复安装'
            ) : (
              '一键安装'
            )}
          </Btn>
          <span className="ab-muted ab-small">
            {(draft.song.root || '') !== (saved.root || '') ? (
              '安装位置改了，先保存设置'
            ) : status.root ? (
              <Fragment>
                {'安装目录 '}
                <code>{status.root}</code>
              </Fragment>
            ) : null}
          </span>
        </div>
        {status.install?.running ? <InstallProgress inst={status.install} /> : null}
        {status.install?.ok === true && !status.install?.running ? (
          <div className="ab-note song-options">{'✓ ' + status.install.message}</div>
        ) : null}
        {status.install?.log?.length ? (
          <details className="song-options">
            <summary className="ab-muted ab-small song-clickable">
              详细日志
            </summary>
            <div className="ab-logs song-install-log">
              {status.install.log.slice(-20).join('\n')}
            </div>
          </details>
        ) : null}
        {status.install?.ok === false && !status.install?.running ? (
          <div className="ab-note err song-options">
            <div>{status.install.message}</div>
            <div className="ab-flex song-options">
              <Btn
                small
                kind="primary"
                onClick={async () => {
                  const r = await post('/song/install')
                  toast(r.message)
                  setTimeout(load, 800)
                }}
              >
                再试一次
              </Btn>
              <Btn
                small
                onClick={() => {
                  try {
                    navigator.clipboard.writeText(
                      [
                        'Aurabot ' + st.version + ' 翻唱安装失败',
                        status.install.message,
                        '',
                        status.install.error || '',
                        '',
                        ...(status.install.log || []).slice(-30),
                      ].join('\n'),
                    )
                    toast('报错复制好了，发给作者就行', 'ok')
                  } catch (e) {
                    toast('复制失败，展开「详细日志」手动复制吧', 'err')
                  }
                }}
              >
                复制报错
              </Btn>
              <span className="ab-muted ab-small">已经下好的部分不会重下</span>
            </div>
          </div>
        ) : null}
      </Card>
      <VoiceImport s={status} toast={toast} onChange={load} go={go} />
      <Card title="声音" desc="用哪个音色唱、默认变调和语音条的长度。">
        <Row label="音色">
          {voices.length ? (
            <Select
              value={draft.song.voice || (voices[0] && voices[0].value)}
              options={voices}
              onChange={(v) => setDraft(setPath(draft, 'song.voice', v))}
            />
          ) : (
            <span className="ab-muted">还没有模型</span>
          )}
        </Row>
        <Row
          label="自动定变调"
          hint="没指定变调时，先听原唱人声是男声还是女声，再按下面的声线定 0 / +12 / -12（只升降整八度，不和伴奏跑调）"
        >
          {f.sw('song.autoPitch')}
        </Row>
        <Row label="她的声线" hint="当前音色是女声还是男声，自动定变调按这个算">
          {f.choices('song.selfVoice', [
            { value: 'female', label: '女声' },
            { value: 'male', label: '男声' },
          ])}
        </Row>
        <Row
          label="默认变调"
          hint="自动定变调关着、或者测不出原唱音高时用；面板试唱也按这个"
        >
          {f.range(
            'song.pitch',
            -12,
            12,
            1,
            (v) => (v > 0 ? '+' : '') + v + ' 半音',
          )}
        </Row>
        <Row label="语音条最长" hint="歌比这个长就截一段">
          {f.range('song.maxVoiceSec', 30, 300, 10, (v) => v + ' 秒')}
        </Row>
        <Row label="截哪一段">
          {f.choices('song.clipStart', [
            {
              value: 'auto',
              label: '副歌附近',
              desc: '自动分析音量和重复段找副歌入口（分析失败回退约 30%）',
            },
            { value: 'head', label: '从头开始' },
          ])}
        </Row>
        <Row label="人声音量">
          {f.range(
            'song.vocalVolume',
            0.2,
            2,
            0.05,
            (v) => Math.round(v * 100) + '%',
          )}
        </Row>
        <Row label="伴奏音量">
          {f.range(
            'song.instVolume',
            0.1,
            2,
            0.05,
            (v) => Math.round(v * 100) + '%',
          )}
        </Row>
        <Row
          label="限制点歌权限"
          hint="开启时主人和权限页授权的私聊对象可以点歌。"
        >
          {f.sw('song.ownerOnly')}
        </Row>
      </Card>
      <Card
        title="网易云"
        desc="不登录也能唱免费歌；会员歌、版权歌要填网易云的 Cookie。"
      >
        <Row
          label="Cookie（MUSIC_U）"
          hint="电脑浏览器登录 music.163.com → F12 → 应用 / 存储 → Cookie → 复制 MUSIC_U 的值。"
        >
          {f.text('song.neteaseCookie', {
            type: 'password',
            size: 'wide',
            placeholder: '没有就留空',
          })}
        </Row>
        <div className="ab-flex song-hint">
          <Btn
            small
            onClick={async () => {
              const r = await get('/song/account')
              setAcct(r)
            }}
          >
            检查登录
          </Btn>
          {acct ? (
            <span
              className="ab-small"
              data-account-status={acct.ok ? 'ready' : 'warn'}
            >
              {acct.ok
                ? '已登录：' +
                  acct.nickname +
                  (acct.vip ? '（会员）' : '（不是会员，只能下免费歌）')
                : acct.message}
            </span>
          ) : null}
        </div>
      </Card>
      <Card title="试唱" desc="选定接收账号后，制作好的语音会发到主人私聊。">
        <Row label="接收账号">
          <Select
            value={selected}
            onChange={setRecipient}
            options={[
              {
                value: '',
                label: targets.length ? '选择主人私聊' : '暂无已上线的机器人',
              },
              ...targets,
            ]}
          />
        </Row>
        <div className="ab-flex">
          <input
            className="ab-input song-account-input"
            placeholder="歌名，可以带歌手：小幸运 田馥甄"
            value={q}
            data-empty={q == null || q === '' || undefined}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
          />
          <Btn small onClick={search} disabled={!q.trim()}>
            搜索
          </Btn>
          <span className="ab-muted ab-small">变调</span>
          <input
            className="ab-input sm"
            type="number"
            min={-24}
            max={24}
            value={pitch}
            data-empty={pitch == null || pitch === '' || undefined}
            onChange={(e) => setPitch(Number(e.target.value) || 0)}
          />
        </div>
        <Row
          label="这次唱哪一段"
          hint={`都留空沿用上方设置；只填时长就从头唱。本次最长 ${saved.maxVoiceSec} 秒，改上限要先保存。`}
        >
          <input
            className="ab-input sm"
            type="number"
            min={0}
            max={86400}
            step={1}
            aria-label="开始秒数"
            placeholder="开始秒数"
            value={startSec}
            data-empty={startSec == null || startSec === '' || undefined}
            onChange={(e) => setStartSec(e.target.value)}
          />
          <span className="ab-muted">秒起，唱</span>
          <input
            className="ab-input sm"
            type="number"
            min={1}
            max={saved.maxVoiceSec}
            step={1}
            aria-label="片段时长"
            placeholder="时长"
            value={durationSec}
            data-empty={durationSec == null || durationSec === '' || undefined}
            onChange={(e) => setDurationSec(e.target.value)}
          />
          <span className="ab-muted">秒</span>
        </Row>
        {!validSegment ? (
          <div className="ab-note warn" role="alert">
            开始位置填非负整数；时长填正整数，不能超过已保存的最长时长。
          </div>
        ) : null}
        {found === null ? null : found.length === 0 ? (
          <div className="ab-muted song-options">没搜到</div>
        ) : (
          <table className="ab-table song-section">
            <tbody>
              {found.map((x) => (
                <tr key={x.id}>
                  <td>
                    {x.name}
                    {x.vip ? (
                      <span className="ab-badge song-inline-note">会员</span>
                    ) : null}
                  </td>
                  <td className="ab-muted">{x.artists}</td>
                  <td className="ab-muted">
                    {Math.floor(x.durationSec / 60) +
                      ':' +
                      String(x.durationSec % 60).padStart(2, '0')}
                  </td>
                  <td>
                    <Btn
                      small
                      kind="primary"
                      disabled={
                        !status.ready || !draft.song.enabled || !validSegment
                      }
                      onClick={() => sing(x)}
                    >
                      唱给我听
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!draft.song.enabled ? (
          <div className="ab-muted ab-small song-options">
            先打开上面的「翻唱」开关并保存。
          </div>
        ) : null}
        {status.current ? (
          <div className="ab-note song-section">
            <i className="ab-spin" />
            {' 正在唱「' +
              status.current.title +
              '」：' +
              status.current.stage +
              (status.current.clip
                ? `（第 ${status.current.clip.startSec} 秒起，最多 ${status.current.clip.durationSec} 秒）`
                : '') +
              (status.queue.length ? '（后面还有 ' + status.queue.length + ' 首）' : '')}
          </div>
        ) : null}
        {status.history.length ? (
          <div className="ab-list song-section">
            {status.history.map((x, i) => (
              <div key={i} className="ab-li">
                <div className="meta">{timeAgo(x.at)}</div>
                <div className="body">
                  {(x.ok ? '✓ ' : '✗ ') +
                    x.title +
                    (x.voice
                      ? ' · ' +
                        x.voice +
                        (x.pitch
                          ? ' ' + (x.pitch > 0 ? '+' : '') + x.pitch
                          : '')
                      : '')}
                  <div className="ab-muted ab-small">
                    {(x.clip
                      ? `第 ${x.clip.startSec} 秒起，最多 ${x.clip.durationSec} 秒 · `
                      : '') + x.message}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Card>
    </div>
  )
}

/** 本地接口：数据目录 local/ 里的脚本接管语音合成、生图、翻唱换声、语音识别。 */

function VoiceImport({ s, toast, onChange, go }) {
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState('')
  const upload = async (files) => {
    for (const file of [...files]) {
      if (!/\.(zip|pth|index|ckpt)$/i.test(file.name)) {
        toast('「' + file.name + '」不是 .zip / .pth / .index / .ckpt', 'err')
        continue
      }
      setBusy(
        '正在导入「' +
          file.name +
          '」（' +
          Math.round(file.size / 1024 / 1024) +
          'MB）…',
      )
      const r = await fetch(
        API + '/song/import?name=' + encodeURIComponent(file.name),
        { method: 'POST', body: file },
      )
        .then((x) => x.json())
        .catch((e) => ({ ok: false, message: '上传失败：' + e.message }))
      toast(r.message, r.ok ? 'ok' : 'err')
    }
    setBusy('')
    onChange()
  }
  const pick = () => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.multiple = true
    inp.accept = '.zip,.pth,.index,.ckpt'
    inp.onchange = () => inp.files && upload(inp.files)
    inp.click()
  }
  return (
    <Card
      title="音色模型"
      desc="插件不自带音色。把你有权使用的 RVC 模型导进来：.pth（可以带 .index），或者装着它们的 zip。只存在本机。需要接其他换声模型或自定义接口时，可直接在「自定义服务」接入。"
      right={
        go ? (
          <Btn small kind="ghost" onClick={() => go('local')}>
            自定义服务 →
          </Btn>
        ) : null
      }
    >
      <div
        className={'ab-drop' + (over ? ' over' : '')}
        role="button"
        tabIndex={0}
        onClick={pick}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && pick()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          upload(e.dataTransfer.files)
        }}
      >
        {busy ? (
          <span>
            <i className="ab-spin" />
            {' ' + busy}
          </span>
        ) : (
          <span>把 .zip / .pth / .index 拖到这里，或者点击选择文件</span>
        )}
      </div>
      {s.parts && !s.parts.separatorModel && (s.separatorLinks || []).length ? (
        <div className="ab-note song-section">
          <b>人声分离模型下不动？</b>
          {
            ' 安装时会自动试好几个源（断了能接着下，太慢会换源）。实在不行，用浏览器或下载工具下好下面任一个（约 640 MB，是同一个文件），拖进上面这个框就行，插件会核对文件对不对：'
          }
          {(s.separatorLinks || []).map((u) => (
            <div key={u} className="ab-flex song-detail">
              <code className="ab-small song-download-url">{u}</code>
              <Btn
                small
                kind="ghost"
                onClick={() => {
                  navigator.clipboard.writeText(u)
                  toast('复制了', 'ok')
                }}
              >
                复制
              </Btn>
            </div>
          ))}
        </div>
      ) : null}
      {s.voices.length && !s.enabled ? (
        <div className="ab-note warn song-section">
          音色导入好了，但翻唱开关还没开（这一页最上面），打开并保存后ta才会唱。
        </div>
      ) : null}
      {s.voices.length === 0 ? (
        <div className="ab-muted ab-small song-options">还没有音色。</div>
      ) : (
        <div className="ab-list song-section">
          {s.voices.map((v) => (
            <div key={v.id} className="ab-li">
              <div className="body">
                <b>{v.id}</b>
                {v.hasIndex ? (
                  <span className="ab-muted ab-small">{' · 带 index'}</span>
                ) : null}
              </div>
              <Btn
                small
                kind="ghost"
                onClick={async () => {
                  if (!(await confirmAction('删掉音色「' + v.id + '」？')))
                    return
                  const r = await post('/song/voice/delete', { id: v.id })
                  toast(r.message, r.ok ? 'ok' : 'err')
                  onChange()
                }}
              >
                删除
              </Btn>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export { Song }

import styles from './panel.css'
import { confirmAction } from '../../../../client/core/ui/dialog.ts'
import { accountName } from '../../../../client/core/ui/bot-account.ts'
import React, {
  useState,
  useEffect,
  useRef,
} from '../../../../client/core/ui/react.ts'
import {
  API,
  bustCache,
  get,
  getCached,
  post,
} from '../../../../client/core/api/api.ts'
import { pct, setPath } from '../../../../client/core/ui/format.ts'
import {
  Btn,
  Card,
  Empty,
  FaceMapCard,
  Range,
  Row,
  Select,
  cx,
  useField,
} from '../../../../client/core/ui/ui.ts'
// 和 src/features/companion.js 的 moodEffects 严丝合缝：心情区间 → 贴表情系数
const REACT_MOOD_BANDS = [
  ['85 以上', 1.6],
  ['70–84', 1.25],
  ['50–69', 1],
  ['35–49', 0.5],
  ['35 以下', 0.3],
]

const collectors = [
  { value: 'owner', label: '仅主人' },
  { value: 'all', label: '全部人' },
  { value: 'privateWhitelist', label: '私聊白名单的人' },
]

function Stickers({ st, draft, setDraft, toast }) {
  const f = useField(draft, setDraft)
  // 起名用哪个模型：列 DSH 里已经接好的模型，能看图的标出来（AI 补全必须看图）
  const [models, setModels] = useState(null)
  useEffect(() => {
    getCached('/models')
      .then((r) => setModels(r.list || []))
      .catch(() => setModels([]))
  }, [])
  const cm = (draft.stickers && draft.stickers.captionModel) || {}
  const cmKey = cm.provider && cm.model ? cm.provider + '::' + cm.model : ''
  const cmHit =
    cmKey && models
      ? models.find((m) => m.provider + '::' + m.model === cmKey)
      : null
  const pickCaptionModel = (v) => {
    const [p, ...rest] = String(v || '').split('::')
    setDraft(
      setPath(
        setPath(draft, 'stickers.captionModel.provider', v ? p : ''),
        'stickers.captionModel.model',
        v ? rest.join('::') : '',
      ),
    )
  }
  return (
    <div className="ab-grid ab-stickers-panel">
      <style>{styles}</style>
      <Card
        className="ab-sticker-preferences"
        title="表情包"
        right={f.sw('stickers.enabled')}
        desc="聊天时从表情库配图；关闭后不发表情包。"
      >
        <Row
          label={
            draft.stickers.limitTagged ? '回复配表情的概率' : '自动配表情的概率'
          }
          hint={
            draft.stickers.limitTagged
              ? draft.stickers.keywordExemption
                ? '有正文且未命中关键词时按此概率；纯表情或命中关键词时保留。'
                : '每段回复按此概率决定是否配表情；0% 不配，100% 不限。'
              : '只控制自动补图，会随心情变化；模型自己选的表情仍会发送。'
          }
        >
          {f.percent('stickers.autoChance')}
        </Row>
        <Row
          label="回复里的表情也受概率限制"
          hint={
            draft.stickers.keywordExemption && draft.stickers.limitTagged
              ? '纯表情直接保留；带文字的回复按下方关键词判断，可能误放或漏判。'
              : '会删掉没抽中的表情，但不改正文，可能“说要发图却没发”。更在意聊天连贯时请关闭；表情制作不受影响。'
          }
        >
          {f.sw('stickers.limitTagged', { title: '回复里的表情也受概率限制' })}
        </Row>
        {draft.stickers.limitTagged ? (
          <Row
            label="纯表情或提到图片时保留（实验性）"
            hint="只发表情，或正文命中“图、表情、一张、看看”等词时保留；其余按概率。关键词匹配可能误判。"
          >
            {f.sw('stickers.keywordExemption', {
              title: '纯表情或提到图片时保留（实验性）',
            })}
          </Row>
        ) : null}
        {st?.faceMaps?.length > 0 && (
          <Row
            label="夹平台小黄脸"
            hint="回复里能夹 平台自带的系统表情（/捂脸 /斜眼笑 这种），和文字在同一条消息里"
          >
            {f.sw('stickers.faces')}
          </Row>
        )}
        <Row label="偷表情" hint="别人发的表情包会被收藏（普通照片不收）。">
          {f.sw('stickers.collect')}
        </Row>
        {draft.stickers.collect && (
          <div className="ab-sticker-sources">
            <Row label="从群里收藏">{f.sw('stickers.fromGroups')}</Row>
            <Row label="从私聊收藏">{f.sw('stickers.fromPrivate')}</Row>
          </div>
        )}
        {draft.stickers.collect ? (
          <Row
            label="收藏谁的表情包"
            hint="收藏范围同时受群聊和私聊开关限制。私聊白名单来自「会话限制」中相应平台和机器人的用户 ID。"
          >
            <div className="ab-sticker-mode">
              {f.choices('stickers.collectWho', collectors)}
            </div>
          </Row>
        ) : null}
        <Row label="每小时最多收">
          {f.num('stickers.maxPerHour', { min: 0 })}
          <span className="ab-muted">张</span>
        </Row>
        <Row
          label="表情库最多存"
          hint="平台收藏表情有数量上限，满了就收不进去了。超过这个数会自动清掉最少用的偷来的表情（你自己加的不会动）"
        >
          {f.num('stickers.maxLibrary', { min: 20, max: 2000 })}
          <span className="ab-muted">张</span>
        </Row>
        <Row
          label="看图起名"
          hint="收下后让模型看图起个 12 字以内的备注；库里已有的名字可以点右边「AI 补全标签」批量补"
        >
          {f.sw('stickers.caption')}
        </Row>
        <Row
          label="起名用的模型"
          hint="AI 补全标签 / 看图起名都要看图：留空就用「模型」页那个聊天模型，也可以单独挑一个 DSH 里已经接好的视觉模型。"
        >
          <Select
            value={cmKey}
            width={320}
            options={[
              {
                value: '',
                label: '跟随聊天模型',
                desc: '和「模型」页选的一样',
              },
            ].concat(
              (models || []).map((m) => ({
                value: m.provider + '::' + m.model,
                label:
                  m.name +
                  (m.vision === true
                    ? '（能看图）'
                    : m.vision === false
                      ? '（不看图）'
                      : ''),
                desc: m.provider,
                group: m.provider,
              })),
            )}
            onChange={pickCaptionModel}
          />
          {models === null ? (
            <span className="ab-muted ab-small">{' 正在查模型…'}</span>
          ) : null}
          {cmHit && cmHit.vision === false ? (
            <span className="ab-small sticker-warning">
              {' 这个模型看不了图，起名会被跳过'}
            </span>
          ) : null}
        </Row>
      </Card>
      <AccountLibrary st={st} toast={toast} />
      <Card
        title="贴表情"
        right={f.sw('stickers.react')}
        desc="默认关。打开后看到谁的消息，就可能贴个表情——不一定回话，只在旁边看着也行。emoji 直接给 Unicode 码点（🍬 127852、👍 128077），平台老表情是另一套编号（❓ 10068），两种混着用都行。"
      >
        <Row
          label="主动贴表情的概率"
          hint="默认 15%，和「表情包」那张卡里的自动配表情各算各的，互不影响；心情好会更频繁"
        >
          <Range
            min={0}
            max={100}
            value={pct(draft.stickers.reactChance ?? 0.15)}
            onChange={(v) =>
              setDraft(setPath(draft, 'stickers.reactChance', v / 100))
            }
            fmt={(v) => v + '%'}
          />
        </Row>
        <Row
          label="概率表"
          hint="实际概率 = 拖拽条的值 × 心情系数（心情越高越爱贴；超过 100% 就是必贴）"
        >
          {(() => {
            const base = Number(draft.stickers.reactChance ?? 0.15) || 0
            return (
              <table className="sticker-probabilities">
                <thead>
                  <tr>
                    <th scope="col">心情</th>
                    <th scope="col">系数</th>
                    <th scope="col">实际概率</th>
                  </tr>
                </thead>
                <tbody>
                  {REACT_MOOD_BANDS.map(([label, mult]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{mult}×</td>
                      <td>
                        {Math.min(
                          100,
                          Math.round(base * Number(mult) * 1000) / 10,
                        )}
                        %
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          })()}
        </Row>
        <Row label="每小时上限" hint="每个会话单独算，免得在热闹的群里刷屏">
          {f.range('stickers.reactMaxPerHour', 0, 60, 1, (v) => v + ' 次')}
        </Row>
      </Card>
      <FaceMapCard sources={st?.faceMaps || []} />
    </div>
  )
}

function AccountLibrary({ st, toast }) {
  const [selected, setSelected] = useState('')
  const accounts = (st.connections || []).filter(
    (row) => row.platform && row.id && row.selfId,
  )
  const options = accounts.map((row) => ({
    value: new URLSearchParams({
      platform: row.platform,
      botId: row.id,
      selfId: row.selfId,
    }).toString(),
    label: row.platform + ' · ' + accountName(row, accounts),
  }))
  const scope = options.some((o) => o.value === selected)
    ? selected
    : !selected && options.length === 1
      ? options[0].value
      : ''
  return (
    <Card title="账号表情库">
      {options.length ? (
        <div className="ab-flex">
          <span>机器人账号</span>
          <Select
            ariaLabel="表情库所属机器人"
            value={scope}
            placeholder="请选择机器人"
            options={options}
            onChange={setSelected}
          />
        </div>
      ) : (
        <p className="ab-muted">接入机器人后即可管理它的表情。</p>
      )}
      {scope && <Library key={scope} scope={scope} toast={toast} />}
    </Card>
  )
}

function Library({ scope, toast }) {
  const scoped = (path) => path + (path.includes('?') ? '&' : '?') + scope
  const [favorites, setFavorites] = useState(false)
  const [items, setItems] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [stickerTotal, setStickerTotal] = useState(0)
  const [moreBusy, setMoreBusy] = useState(false)
  const fileRef = useRef(null)
  const load = () =>
    getCached(scoped('/stickers?limit=40&offset=0')).then((r) => {
      if (r.ok === false) {
        toast(r.message, 'err')
        setItems([])
        return
      }
      setFavorites(Boolean(r.favorites))
      setItems(r.items || [])
      setHasMore(Boolean(r.hasMore))
      setStickerTotal(Number(r.total) || 0)
    })
  const loadMore = async () => {
    if (moreBusy || !hasMore) return
    setMoreBusy(true)
    try {
      const r = await getCached(
        scoped('/stickers?limit=40&offset=' + (items || []).length),
      )
      if (r.ok === false) return toast(r.message || '加载失败', 'err')
      setItems((prev) => [...(prev || []), ...(r.items || [])])
      setHasMore(Boolean(r.hasMore))
      setStickerTotal(Number(r.total) || 0)
    } finally {
      setMoreBusy(false)
    }
  }
  const removeStickers = (md5s) => {
    const gone = new Set(md5s)
    const removed = (items || []).filter((i) => gone.has(i.md5)).length
    if (!removed) return
    const nextLoaded = Math.max(0, (items || []).length - removed)
    const nextTotal = Math.max(0, stickerTotal - removed)
    setItems((prev) => (prev || []).filter((i) => !gone.has(i.md5)))
    setStickerTotal(nextTotal)
    setHasMore(nextTotal > nextLoaded)
  }
  const editSticker = (md5, patch) => {
    setItems((prev) =>
      (prev || []).map((i) => (i.md5 === md5 ? { ...i, ...patch } : i)),
    )
  }
  useEffect(() => {
    load()
  }, [])
  const [newName, setNewName] = useState('')
  // 多选：勾中若干张，一次确认全部删掉（不用一张张点、一张张确认）
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState([])
  const [dropRemote, setDropRemote] = useState(true)
  // AI 批量补名字 / 标签：后台跑，这里每 2 秒看一次进度
  const [job, setJob] = useState(null)
  const [redoAll, setRedoAll] = useState(false)
  const shown = useRef(0)
  const jobRunning = Boolean(job && job.running)
  // 面板关掉再打开时，后台可能还有一轮在跑：接上它的进度，别让按钮看起来能再点一次
  useEffect(() => {
    get(scoped('/sticker/caption-status')).then((r) => {
      if (r && r.running) {
        shown.current = r.done || 0
        setJob(r)
      }
    })
  }, [])
  useEffect(() => {
    if (!jobRunning) return undefined
    let live = true
    const timer = setInterval(async () => {
      const r = await get(scoped('/sticker/caption-status'))
      if (!live || !r || r.ok === false) return
      setJob(r)
      if (!r.running) {
        clearInterval(timer)
        bustCache()
        load()
        toast(r.message || '整理完了', r.failed ? 'err' : 'ok')
      } else if ((r.done || 0) - shown.current >= 5) {
        shown.current = r.done || 0 // 每跑五张刷一下，新起的名字能早点看到
        bustCache()
        load()
      }
    }, 2000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [jobRunning])
  const startCaption = async () => {
    const r = await post(scoped('/sticker/caption-all'), { all: redoAll })
    if (!r.ok) {
      toast(r.message || '没开始', 'err')
      return
    }
    toast(r.message || '开始了')
    if (!r.total) return
    shown.current = 0
    setJob({
      running: true,
      total: r.total,
      done: 0,
      ok: 0,
      failed: 0,
      skipped: 0,
      last: '',
    })
  }
  const toggle = (md5) =>
    setPicked((cur) =>
      cur.includes(md5) ? cur.filter((x) => x !== md5) : [...cur, md5],
    )
  const allPicked =
    Boolean(items && items.length) && picked.length === items.length
  const dropPicked = async () => {
    if (!picked.length) return
    const n = picked.length
    const ask = dropRemote
      ? '删掉选中的 ' + n + ' 张表情？（平台收藏里也会一起删）'
      : '删掉选中的 ' + n + ' 张表情？（只删本地库，平台收藏保留）'
    if (!(await confirmAction(ask))) return
    const r = await post(scoped('/sticker/delete-batch'), {
      md5s: picked,
      remote: dropRemote,
    })
    toast(
      r.message || (r.ok ? '删掉了 ' + n + ' 张' : '没删成'),
      r.ok ? 'ok' : 'err',
    )
    if (r.ok) {
      removeStickers(picked)
      setPicked([])
    }
  }
  // DSH 是 Electron，不支持 prompt() 弹框：名字在页面上填（不填就自动看图起名）
  const upload = async (files) => {
    const list = [...(files || [])]
    if (!list.length) return
    let ok = 0
    const errs = []
    for (const file of list) {
      // 跟宿主侧 src/features/stickers.js 的 PANEL_UPLOAD_MAX_BYTES 对齐：
      // 那条路是 JSON + base64（体积 ×1.33），所以比平台侧收表情的那一档小。
      if (file.size > 20 * 1024 * 1024) {
        errs.push(file.name + ' 超过 20MB')
        continue
      }
      try {
        const data = await new Promise((res, rej) => {
          const fr = new FileReader()
          fr.onload = () => res(fr.result)
          fr.onerror = () => rej(new Error('读不了这个文件'))
          fr.readAsDataURL(file)
        })
        const r = await post(scoped('/sticker/upload'), {
          data,
          name: list.length === 1 ? newName.trim().slice(0, 12) : '',
        })
        if (r.ok) ok++
        else errs.push(file.name + '：' + (r.reason || r.message || '没加成功'))
      } catch (e) {
        errs.push(file.name + '：' + e.message)
      }
    }
    setNewName('')
    toast(
      errs.length
        ? (ok ? `加好 ${ok} 张；` : '') + errs.join('；')
        : `加好了 ${ok} 张`,
      errs.length ? 'err' : 'ok',
    )
    load()
  }
  // 右上角工具条：平时是上传 / 导入 / AI 补标签 / 多选，多选模式下换成批量操作
  const bar = picking
    ? [
        <span key="n" className="ab-muted ab-small">
          {'已选 ' + picked.length + ' 张'}
        </span>,
        <Btn
          key="all"
          small
          kind="ghost"
          onClick={() =>
            setPicked(allPicked ? [] : (items || []).map((i) => i.md5))
          }
        >
          {allPicked ? '全不选' : '全选'}
        </Btn>,
        <Btn
          key="inv"
          small
          kind="ghost"
          onClick={() =>
            setPicked(
              (items || [])
                .map((i) => i.md5)
                .filter((md5) => !picked.includes(md5)),
            )
          }
        >
          反选
        </Btn>,
        <label
          key="qq"
          className="ab-small ab-muted"
          title="取消勾选就只删本地库，平台收藏里的表情留着"
        >
          <input
            type="checkbox"
            checked={dropRemote}
            onChange={(e) => setDropRemote(e.target.checked)}
          />
          {' 连平台收藏一起删'}
        </label>,
        <Btn
          key="del"
          small
          kind="danger"
          disabled={!picked.length}
          onClick={dropPicked}
        >
          删除所选
        </Btn>,
        <Btn
          key="end"
          small
          kind="ghost"
          onClick={() => {
            setPicking(false)
            setPicked([])
          }}
        >
          取消多选
        </Btn>,
      ]
    : [
        <input
          key="file"
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            upload(e.target.files)
            e.target.value = ''
          }}
        />,
        <input
          key="name"
          className="ab-input sm sticker-upload-name"
          placeholder="名字（可不填）"
          value={newName}
          data-empty={!newName || undefined}
          onChange={(e) => setNewName(e.target.value)}
        />,
        <Btn
          key="up"
          small
          onClick={() => fileRef.current && fileRef.current.click()}
        >
          ＋ 上传
        </Btn>,
        favorites && (
          <Btn
            key="imp"
            small
            title="把机器人账号的收藏里已有的表情导进来"
            onClick={async () => {
              toast('正在从平台收藏导入…')
              const r = await post(scoped('/sticker/import-favorites'))
              toast(r.message, r.ok === false ? 'err' : 'ok')
              load()
            }}
          >
            从平台收藏导入
          </Btn>
        ),
        <Btn
          key="ai"
          small
          kind="primary"
          disabled={jobRunning}
          title="用「起名用的模型」看图（默认跟随聊天模型），给还没有名字或标签的表情起名字、打标签（后台跑，可以关掉面板）"
          onClick={startCaption}
        >
          AI 补全标签
        </Btn>,
        <label
          key="redo"
          className="ab-small ab-muted"
          title="勾上以后连已经有名字的也重新起一遍（会重新花模型调用）"
        >
          <input
            type="checkbox"
            checked={redoAll}
            onChange={(e) => setRedoAll(e.target.checked)}
          />
          {' 全部重做'}
        </label>,
        <Btn
          key="pick"
          small
          kind="ghost"
          onClick={() => {
            setPicking(true)
            setPicked([])
          }}
        >
          多选
        </Btn>,
        <Btn
          key="reload"
          small
          kind="ghost"
          onClick={() => {
            bustCache()
            load()
          }}
        >
          刷新
        </Btn>,
      ]
  return (
    <Card
      title={
        '表情库' +
        (items
          ? '（' +
            items.length +
            (stickerTotal > items.length ? '/' + stickerTotal : '') +
            ' 张）'
          : '')
      }
      right={<div className="ab-flex">{bar}</div>}
    >
      {job ? (
        <div className="ab-flex sticker-job">
          {job.running ? (
            <i key="s" className="ab-spin" />
          ) : (
            <span
              key="k"
              className={job.failed ? 'sticker-warning' : 'sticker-done'}
            >
              ✓
            </span>
          )}
          <span key="t" className="ab-small">
            {job.running
              ? 'AI 起名中 ' +
                (job.done || 0) +
                ' / ' +
                (job.total || 0) +
                (job.model ? '（' + job.model + '）' : '') +
                (job.last ? '，刚起好「' + job.last + '」' : '')
              : job.message || '整理完了'}
          </span>
          {job.running ? (
            <div key="bar" className="ab-progress">
              <i
                style={{
                  width:
                    Math.round(
                      ((job.done || 0) / Math.max(job.total || 1, 1)) * 100,
                    ) + '%',
                }}
              />
            </div>
          ) : null}
          {job.running ? (
            <Btn
              key="stop"
              small
              kind="ghost"
              onClick={async () => {
                const r = await post(scoped('/sticker/caption-stop'), {})
                toast(r.message || '停了')
              }}
            >
              停
            </Btn>
          ) : (
            <Btn key="ok" small kind="ghost" onClick={() => setJob(null)}>
              知道了
            </Btn>
          )}
        </div>
      ) : null}
      {items === null ? (
        <Empty icon="⏳" text="加载中…" />
      ) : items.length === 0 ? (
        <Empty
          icon="🐳"
          text="表情库还是空的。别人在群里发表情包，ta会自己收；也可以点右上角上传。"
        />
      ) : (
        <div className={cx('ab-stickers', picking && 'picking')}>
          {items.map((it) => (
            <StickerCell
              key={it.md5}
              it={it}
              scoped={scoped}
              onChanged={load}
              onDeleted={(md5) => removeStickers([md5])}
              onEdited={editSticker}
              toast={toast}
              picking={picking}
              selected={picked.includes(it.md5)}
              onToggle={toggle}
            />
          ))}
        </div>
      )}
      {hasMore ? (
        <div className="ab-flex sticker-more">
          <Btn small kind="ghost" disabled={moreBusy} onClick={loadMore}>
            {moreBusy
              ? '加载中…'
              : `加载更多（已显示 ${items ? items.length : 0}/${stickerTotal}）`}
          </Btn>
        </div>
      ) : null}
    </Card>
  )
}

/**
 * 一张表情：名字（备注）和标签都能直接改，改完离开输入框就保存（#31：模型起的名字 / 标签不对时手动纠正）。
 * 多选模式下整张卡片就是勾选框，点一下就选中。
 */

function StickerCell({
  it,
  scoped,
  onChanged,
  onDeleted,
  onEdited,
  toast,
  picking,
  selected,
  onToggle,
}) {
  const [name, setName] = useState(it.name || '')
  const tagText = (it.tags || []).join(' ')
  const [tags, setTags] = useState(tagText)
  // 外面改了（AI 起名 / 刷新列表）时，框里跟着换成新的
  useEffect(() => {
    setName(it.name || '')
  }, [it.name])
  useEffect(() => {
    setTags((it.tags || []).join(' '))
  }, [(it.tags || []).join(' ')])
  const save = async (body, label) => {
    const r = await post(scoped('/sticker/rename'), { md5: it.md5, ...body })
    toast(
      r.ok ? label + '改好了' : '没改成：' + (r.message || '找不到这张表情'),
      r.ok ? 'ok' : 'err',
    )
    if (r.ok) {
      if (onEdited) onEdited(it.md5, body)
      else onChanged()
    }
  }
  return (
    <div
      className={cx('ab-sticker', picking && 'pick', selected && 'on')}
      onClick={picking ? () => onToggle(it.md5) : undefined}
      title={
        picking ? (selected ? '再点一下取消选中' : '点一下选中这张') : undefined
      }
    >
      <img
        src={API + scoped('/sticker/image?md5=' + it.md5)}
        alt={it.name || '表情'}
        loading="lazy"
      />
      {picking ? <span className="ck">{selected ? '✓' : ''}</span> : null}
      <input
        className="nm"
        value={name}
        data-empty={!name || undefined}
        placeholder="未命名（点这里改）"
        title="名字 / 备注，最多 12 字"
        maxLength={12}
        readOnly={Boolean(picking)}
        tabIndex={picking ? -1 : undefined}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (!picking && name !== (it.name || '')) save({ name }, '名字')
        }}
      />
      <input
        className="tg"
        value={tags}
        data-empty={!tags || undefined}
        placeholder="加标签，空格隔开"
        title="标签，空格或逗号隔开，最多 5 个"
        readOnly={Boolean(picking)}
        tabIndex={picking ? -1 : undefined}
        onChange={(e) => setTags(e.target.value)}
        onBlur={() => {
          if (!picking && tags.trim() !== tagText)
            save(
              {
                tags: tags
                  .split(/[\s,，、#]+/)
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .slice(0, 5),
              },
              '标签',
            )
        }}
      />
      {picking ? null : (
        <button
          type="button"
          className="ab-btn sm danger x"
          title="删除"
          onClick={async () => {
            if (!(await confirmAction('删掉这张表情？（平台收藏里也会删）')))
              return
            const r = await post(scoped('/sticker/delete'), { md5: it.md5 })
            if (r.ok) {
              if (onDeleted) onDeleted(it.md5)
              else onChanged()
            }
          }}
        >
          ✕
        </button>
      )}
    </div>
  )
}

export { Stickers, StickerCell }

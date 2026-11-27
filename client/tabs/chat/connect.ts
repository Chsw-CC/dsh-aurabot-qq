import { useState, Fragment } from '../../core/ui/react.ts'
import { API, get, post } from '../../core/api/api.ts'
import { Btn, Card, Row, cx, h, useField } from '../../core/ui/ui.ts'

const STAGE_TEXT = { connected: '在线', connecting: '连接中', disconnected: '断开了', disabled: '总开关关着' }
const STAGE_DOT = { connected: 'ok', connecting: 'warn', disconnected: 'err' }

function Connect({ st, draft, setDraft, toast, reload }) {
  const f = useField(draft, setDraft)
  const [moveTo, setMoveTo] = useState('')
  const [pubBase, setPubBase] = useState(null)
  const [report, setReport] = useState(null)
  const rows = st.connections || []
  const reconnect = async (instance?: string) => { const r = await post('/bots/reconnect', instance ? { instance } : {}); toast(r.message, r.ok ? 'ok' : 'err'); reload() }
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '连接状态', desc: '每个已接入的机器人一行。接入新平台、改适配器配置在「机器人」页。' },
      rows.length
        ? h('div', { className: 'ab-kv' }, ...rows.flatMap((row) => [
          h('span', { key: row.instance + ':k' }, (row.platform || '未知平台') + (row.selfId ? ' · ' + row.selfId : '')),
          h('span', { key: row.instance + ':v', className: 'ab-flex' },
            h('i', { className: cx('ab-dot', STAGE_DOT[row.stage] || '') }),
            STAGE_TEXT[row.stage] || row.status,
            row.reason ? h('span', { className: 'ab-muted ab-small' }, ' ' + row.reason) : null,
            row.stage !== 'connected' && row.instanceId ? h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect(row.instanceId) }, '重连') : null),
        ]))
        : h('div', { className: 'ab-muted ab-small' }, '还没接入任何机器人。'),
      st.problem ? h('div', { className: 'ab-note warn', style: { marginTop: 10 } }, st.problem) : null,
      h('div', { className: 'ab-flex', style: { marginTop: 10 } },
        h(Btn, { small: true, onClick: () => reconnect() }, '全部重新连接'),
        h(Btn, { small: true, kind: 'ghost', onClick: async () => setReport(await get('/diagnose')) }, '一键诊断')),
      report ? h('div', { className: 'ab-kv', style: { marginTop: 10 } }, ...(report.items || []).flatMap((item) => [
        h('span', { key: item.id + ':k' }, item.label),
        h('span', { key: item.id + ':v' }, (item.ok ? '✓ ' : '✗ ') + item.detail + (item.ok || !item.hint ? '' : '（' + item.hint + '）')),
      ])) : null),
    h(Card, { title: '聊天会话放在哪', desc: '每个私聊 / 群都是 DSH 工作区下的一个会话，她在会话里读写文件也在这个文件夹。改了以后新开的会话放到新位置；已有的会话还在原来的地方，想全部挪过去就在「概览」点「重新开始所有会话」。' },
      h(Row, { label: '工作区文件夹', hint: '填完整路径（比如 D:\\Aurabot\\qq-chats）；留空 = 默认位置' }, f.text('workspaceDir', { size: 'wide', placeholder: st.workspaceDir || '' })),
      h('div', { className: 'ab-muted ab-small' }, '现在用的：' + (st.workspaceDir || '—') + (st.workspaceReal && st.workspaceReal !== st.workspaceDir ? '（文件实际在 ' + st.workspaceReal + '）' : '')),
      h(Row, { label: '把现有文件搬过去', hint: '填一个空文件夹的完整路径。已有会话照常接着聊，原路径留一个联接指过去；聊天记录和记忆在用户目录的 .dsh 里，不跟着搬。她正在跑命令时搬不了' },
        h('div', { className: 'ab-flex' },
          h('input', { className: 'ab-input', value: moveTo, placeholder: 'D:\\Aurabot\\qq-chats', onChange: (e) => setMoveTo(e.target.value) }),
          h(Btn, { small: true, disabled: !moveTo.trim(), onClick: async () => {
            const r = await post('/workspace/move', { to: moveTo.trim() })
            toast(r.message, r.ok ? 'ok' : 'err')
            if (r.ok) { setMoveTo(''); reload() }
          } }, '搬过去')))),
    // 远端桌宠直连（2026-11-02）：插件跑在服务器（无桌面）时，桌宠在你自己电脑上运行、直连这里。
    (() => {
      const savedPubBase = ((st.config && st.config.ext && st.config.ext.pet) || {}).publicBaseUrl || ''
      const curPubBase = pubBase == null ? savedPubBase : pubBase
      return h(Card, { title: '远端桌宠直连（可选）', desc: '插件跑在服务器（无桌面）上时，桌宠可以在你自己的电脑上运行、直连这里的插件。填插件对外的完整地址（含 https://，通常是反代域名），点「验证并保存」——插件会请求该地址下自己的一个只读接口，回 200 才算通。保存后「桌宠」页会出现「下载客户端包」，服务器上的 Electron 安装/启动按钮自动隐藏。留空并保存 = 回到同机模式。⚠ 跨机必须用 https：明文 http 的跨机访问会被直接阻断（安全只靠桌宠令牌一道闸）。' },
        h(Row, { label: '插件对外地址', hint: savedPubBase ? '当前已配置：' + savedPubBase + '。清空并保存 = 关闭远端直连' : '留空 = 同机模式（桌宠和插件在同一台电脑，不用动这里）' },
          h('div', { className: 'ab-flex' },
            h('input', { className: 'ab-input', style: { width: 'min(320px, 100%)' }, placeholder: 'https://bot.example.com', value: curPubBase, onChange: (e) => setPubBase(e.target.value) }),
            h(Btn, { small: true, disabled: !String(curPubBase).trim(), onClick: async () => {
              const r = await post('/panel/pet/public-base', { publicBaseUrl: String(curPubBase).trim() })
              toast(r.message || (r.ok ? '已保存' : '没成功'), r.ok ? 'ok' : 'err')
              if (r.ok) { setPubBase(null); reload() }
            } }, '验证并保存'),
            h(Btn, { small: true, kind: 'ghost', disabled: !String(curPubBase).trim(), title: '服务器自己打不通自己的公网地址（hairpin NAT）时用：不验证直接保存', onClick: async () => {
              const addr = String(curPubBase).trim()
              if (!window.confirm(`确定跳过验证保存「${addr}」吗？\n\n若该地址指向本机/内网（局域网自测），保存会记入审计日志；公网部署请务必用 https 公网域名。`)) return
              const r = await post('/panel/pet/public-base', { publicBaseUrl: addr, force: true, confirm: true })
              toast(r.message || (r.ok ? '已保存' : '没成功'), r.ok ? 'ok' : 'err')
              if (r.ok) { setPubBase(null); reload() }
            } }, '跳过验证保存'),
            savedPubBase ? h(Btn, { small: true, kind: 'ghost', onClick: async () => {
              const r = await post('/panel/pet/public-base', { publicBaseUrl: '' })
              toast(r.message || (r.ok ? '已清空' : '没成功'), r.ok ? 'ok' : 'err')
              if (r.ok) { setPubBase(null); reload() }
            } }, '关闭远端直连') : null)))
    })(),
  )
}

/** 选一张图片当头像（最多 5MB）。 */

async function pickAvatar(toast, reload) {
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.accept = 'image/png,image/jpeg,image/gif,image/webp'
  const file: any = await new Promise((res) => { inp.onchange = () => res(inp.files && inp.files[0]); inp.click() })
  if (!file) return
  if (file.size > 5 * 1024 * 1024) return toast('图片太大了，最多 5MB', 'err')
  const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file) })
  const r = await post('/avatar/upload', { data })
  toast(r.message, r.ok ? 'ok' : 'err')
  reload()
}

const avatarSrc = (st) => API + '/avatar?v=' + ((st.avatar && st.avatar.at) || 0)

function AvatarCard({ st, toast, reload }) {
  const custom = st.avatar && st.avatar.custom
  const sync = (st.modules || []).flatMap((m) => m.routes || []).find((path) => /\/avatar$/.test(path) && path.startsWith('/ext/'))
  const push = async () => {
    if (!confirm('把这张图设成机器人号在平台上的头像？')) return
    const blob = await (await fetch(avatarSrc(st))).blob()
    const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob) })
    const r = await post(sync, { data })
    toast(r.message, r.ok ? 'ok' : 'err')
  }
  return h('div', { className: 'ab-card', style: { marginTop: 12, padding: 14 } },
    h('div', { className: 'ab-flex', style: { alignItems: 'center', gap: 12 } },
      h('img', { src: avatarSrc(st), alt: '头像', style: { width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 18%', border: '2px solid var(--ab-line)' } }),
      h('div', null, h('b', null, '头像'), h('div', { className: 'ab-muted ab-small' }, custom ? '用的是你上传的图片' : '默认的大肥鱼'))),
    h('div', { className: 'ab-flex', style: { marginTop: 10, flexWrap: 'wrap' } },
      h(Btn, { small: true, kind: 'primary', onClick: () => pickAvatar(toast, reload) }, '换一张'),
      custom ? h(Btn, { small: true, kind: 'ghost', onClick: async () => { const r = await post('/avatar/reset'); toast(r.message, 'ok'); reload() } }, '恢复默认') : null,
      sync ? h(Btn, { small: true, kind: 'ghost', onClick: push }, '同步成机器人头像') : null),
    h('div', { className: 'ab-muted ab-small', style: { marginTop: 6 } }, '这是面板里显示的头像。'))
}

export { Connect, pickAvatar, avatarSrc, AvatarCard }

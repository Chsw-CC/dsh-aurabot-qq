import { NoticeWorkspaces } from '../../../packages/modules/persona/web/Panel.tsx'
import { confirmAction } from '../../core/ui/dialog.ts'
import { useState } from '../../core/ui/react.ts'
import { API, post } from '../../core/api/api.ts'
import { Btn, Card, Row, h, useField } from '../../core/ui/ui.ts'


function Connect({ st, draft, setDraft, toast, reload }) {
  const f = useField(draft, setDraft)
  const [moveTo, setMoveTo] = useState('')
  return h('div', { className: 'ab-grid' },
    h(NoticeWorkspaces, { toast }),
    h(Card, { title: '聊天会话放在哪', className: 'ab-path-settings', desc: '每个私聊 / 群都是 DSH 工作区下的一个会话，她在会话里读写文件也在这个文件夹。改了以后新开的会话放到新位置；已有的会话还在原来的地方，想全部挪过去就在「概览」在对应机器人右侧点「重新开始会话」。' },
      h(Row, { label: '工作区文件夹', hint: '填完整路径（比如 D:\\Aurabot\\chats）；留空 = 默认位置' }, f.text('workspaceDir', { size: 'wide', placeholder: st.workspaceDir || '' })),
      h('div', { className: 'ab-muted ab-small' }, '现在用的：' + (st.workspaceDir || '—') + (st.workspaceReal && st.workspaceReal !== st.workspaceDir ? '（文件实际在 ' + st.workspaceReal + '）' : '')),
      h(Row, { label: '把现有文件搬过去', hint: '选一个空文件夹。原路径会链接到新位置，会话可以继续使用。聊天记录和记忆保存在 .dsh 中。请等正在运行的命令结束后再搬移。' },
        h('div', { className: 'ab-flex' },
          h('input', { className: 'ab-input ab-workspace-destination', value: moveTo, placeholder: 'D:\\Aurabot\\chats', onChange: (e) => setMoveTo(e.target.value) }),
          h(Btn, { small: true, disabled: !moveTo.trim(), onClick: async () => {
            const r = await post('/workspace/move', { to: moveTo.trim() })
            toast(r.message, r.ok ? 'ok' : 'err')
            if (r.ok) { setMoveTo(''); reload() }
          } }, '搬过去')))),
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
    if (!await confirmAction('把这张图设成机器人号在平台上的头像？')) return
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

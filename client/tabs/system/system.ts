import { confirmAction } from '../../core/ui/dialog.ts'
import { useState, useEffect, useRef, useCallback, Fragment } from '../../core/ui/react.ts'
import { API, get, post } from '../../core/api/api.ts'
import { copy, fmtBytes, fmtDur, setPath, timeAgo } from '../../core/ui/format.ts'
import { LogLine } from '../../core/log.ts'
import { Btn, Card, Empty, Row, Seg, Select, Switch, cx, h, useField } from '../../core/ui/ui.ts'
import { ScriptTakeover } from '../../core/ui/script-takeover.ts'
import { Song } from '../../../packages/modules/song/web/panel.ts'

function LocalApi({ draft, setDraft, toast }) {
  const f = useField(draft, setDraft)
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState('')
  const [img, setImg] = useState('')
  const load = () => get('/local/status').then(setSt)
  useEffect(() => { load() }, [])
  const act = async (path, slot, label) => { setBusy(slot + label); const r = await post(path, { slot }); setBusy(''); toast(r.message, r.ok ? 'ok' : 'err'); if (r.image) setImg(r.image); load() }
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '本地接口', desc: '想用自己电脑上的模型或服务（GPT-SoVITS 语音、SD WebUI / ComfyUI 画图、自己训练的 so-vits-svc 音色、本地语音识别……）？在这里生成一个脚本模板，照注释改，或者点「复制给 DSH 的话」粘给 DSH，让它帮你改。脚本放在插件数据目录的 local 文件夹里，插件升级不会覆盖；改完保存就生效，不用重启。每一项要打开开关才会用，开启后优先调用本地脚本，执行结果和错误显示在对应项目下。' },
      h('div', { className: 'ab-flex' },
        h('code', { className: 'ab-small', style: { wordBreak: 'break-all', flex: 1 } }, st ? st.dir : '…'),
        h(Btn, { small: true, disabled: !st?.dir, onClick: () => copy(st.dir, toast) }, '复制目录'),
        h(Btn, { small: true, onClick: () => post('/local/open').then((r) => toast(r.message)) }, '打开文件夹'))),
    h(Card, { className: 'ab-path-settings', title: '媒体工具' }, h(Row, { label: 'FFmpeg 路径', hint: st ? ((st.ffmpeg && '已加载 · ' + st.ffmpeg) || '未找到 FFmpeg。请安装后加入 PATH，或填入可执行文件的完整路径。') : '留空时使用 PATH 中的 ffmpeg' }, h('div', { className: 'ab-flex' }, f.text('local.ffmpegPath', { id: 'ab-ffmpeg-path' }),
        h(Btn, { small: true, disabled: !draft.local.ffmpegPath && !st?.ffmpeg, onClick: () => copy(draft.local.ffmpegPath || st.ffmpeg, toast) }, '复制路径')))),
    !st ? h(Empty, { icon: '⏳', text: '加载中…' }) : st.list.map((x) => h(Card, { key: x.slot, title: x.title + '（' + x.file + '）', right: f.sw('local.' + x.slot) },
      h('div', { className: 'ab-flex', style: { marginBottom: 8 } },
        h('span', { className: 'ab-small', style: { color: x.active ? 'var(--ab-ok)' : 'var(--ab-muted)' } },
          x.active && !x.exists ? '等待配置本地脚本' : x.active ? h(ScriptTakeover, { script: x }) : !x.exists ? '还没有这个脚本' : !x.enabled ? '脚本已经有了，开关没开（用内置方式）' : '用内置方式'),
        x.last ? h('span', { className: 'ab-small', style: { color: x.last.ok ? 'var(--ab-ok)' : 'var(--ab-err)' } }, ' · 上次' + (x.last.ok ? '成功，' + x.last.message : '出错：' + x.last.message)) : null),
      h('div', { className: 'ab-flex' },
        x.exists ? null : h(Btn, { small: true, kind: 'primary', disabled: !!busy, onClick: () => act('/local/template', x.slot, 't') }, '生成模板'),
        h(Btn, { small: true, onClick: () => { navigator.clipboard.writeText(x.prompt); toast('复制好了，粘给 DSH，再把【】里那句换成你的情况', 'ok') } }, '复制给 DSH 的话'),
        x.exists && (x.slot === 'tts' || x.slot === 'image') ? h(Btn, { small: true, disabled: !!busy, onClick: () => act('/local/test', x.slot, 'x') }, busy === x.slot + 'x' ? '正在试…' : '试一下') : null),
      x.slot === 'video' ? h(Row, { label: '最多等多久', hint: '超过设定时长仍未生成时，结束本次请求。' }, f.num('local.videoTimeoutMin', { min: 1 }), h('span', { className: 'ab-muted' }, '分钟')) : null,
      x.slot === 'image' && img ? h('img', { src: 'data:image/png;base64,' + img, style: { marginTop: 10, maxWidth: 240, borderRadius: 8 } }) : null)),
  )
}

function RemoteBackup({ toast, st, onRestored }) {
  const [s, setS] = useState(null)
  const [form, setForm] = useState(null)
  const [remoteFiles, setRemoteFiles] = useState(null)
  const [remoteBusy, setRemoteBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'keep' ? Math.max(1, Math.round(Number(e.target.value) || 1)) : (k === 'enabled' || k === 'autoCreate' || k === 'forceOverwrite' || k === 'webdavConfigOnly' ? e.target.checked : e.target.value) })
  const load = () => get('/backup/remote/state').then((state) => {
    setS(state)
    const v = state.remote || {}
    const saved = (st && st.config && st.config.backup && st.config.backup.remote) || {}
    setForm({
      provider: v.provider === 'webdav' || (!v.provider && saved.provider === 'webdav') ? 'webdav' : 'gitee',
      enabled: !!v.enabled, owner: v.owner || '', repo: v.repo || '', token: '', branch: v.branch || 'master',
      time: v.time || '03:30', keep: v.keep || 7, autoCreate: v.autoCreate !== false, forceOverwrite: !!v.forceOverwrite,
      webdavUrl: v.webdav?.url || '', webdavUsername: v.webdav?.username || '', webdavPassword: '',
      webdavConfigOnly: (v.webdav?.configOnly ?? v.configOnly ?? saved.webdav?.configOnly) !== false,
    })
  })
  useEffect(() => { load() }, [])
  const running = Boolean(s && s.job && s.job.running)
  useEffect(() => { if (!running) return; const t = setInterval(load, 1000); return () => clearInterval(t) }, [running])
  const call = (p, body = {}) => fetch(API + p, { method: 'POST', headers: { 'x-aurabot-backup': '1', 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json())
  const after = (r2) => { toast(r2.ok ? (r2.message || '好了') : r2.message, r2.ok ? 'ok' : 'err'); load() }
  if (!form) return null
  const job = s && s.job
  const webdav = form.provider === 'webdav'
  const Input = (k, placeholder, type) => h('input', { className: 'ab-input', type: type || 'text', placeholder, value: form[k], onChange: set(k), style: { minWidth: 0 } })
  const Field = (label, k, placeholder, type?) => h('label', { className: 'ab-backup-field' },
    h('div', { className: 'ab-small ab-muted', style: { marginBottom: 2 } }, label),
    Input(k, placeholder, type))
  const saveBody = () => {
    const b: any = { provider: form.provider, enabled: form.enabled, time: form.time, keep: form.keep }
    if (webdav) {
      b.webdav = { url: form.webdavUrl.trim(), username: form.webdavUsername.trim(), configOnly: form.webdavConfigOnly, ...(form.webdavPassword ? { password: form.webdavPassword } : {}) }
    } else {
      Object.assign(b, { owner: form.owner.trim(), repo: form.repo.trim(), branch: form.branch.trim() || 'master', autoCreate: form.autoCreate, forceOverwrite: form.forceOverwrite })
      if (form.token) b.token = form.token
    }
    return b
  }
  const loadRemote = async () => {
    setRemoteBusy(true)
    try {
      const r = await call('/backup/remote/list')
      if (!r.ok) toast(r.message, 'err')
      else setRemoteFiles(r.files || [])
    } finally { setRemoteBusy(false) }
  }
  const restoreRemote = async (name) => {
    if (!await confirmAction('从 WebDAV 拉回并导入「' + name + '」？\n\n重启 DSH 后，这台电脑上的配置、记忆、人设等会被备份里的内容替换。')) return
    setRestoring(true)
    try {
      const r = await call('/backup/remote/restore', { name })
      toast(r.ok ? (r.message || '已拉回，重启 DSH 后换上') : r.message, r.ok ? 'ok' : 'err')
      if (r.ok) {
        setRemoteFiles(null)
        if (onRestored) onRestored()
      }
    } finally { setRestoring(false) }
  }
  return h(Card, { title: '云备份（Gitee / WebDAV）', className: 'ab-backup-form', desc: '每天到点自动打包一份备份，推到你的私有仓库或 WebDAV，换电脑或坏盘时也能找回来。' },
    h(Seg, {
      value: form.provider,
      onChange: (v) => setForm({ ...form, provider: v }),
      options: [{ value: 'webdav', label: 'WebDAV' }, { value: 'gitee', label: 'Gitee 私有仓库' }],
    }),
    webdav
      ? h('div', { className: 'ab-note warn', style: { margin: '10px 0' } }, '⚠️ 备份里有全部聊天记录、记忆和账号凭证。WebDAV 请用自己可控的私有网盘，并尽量走 HTTPS；插件会自动创建 aurabot-backups 文件夹，只把 zip 上传到你的服务器，不会传给第三方。')
      : h('div', { className: 'ab-note warn', style: { margin: '10px 0' } }, '⚠️ 仓库必须是「私有」的！备份里有你全部的聊天记录、记忆和账号凭证，推到公开仓库等于把它们挂到网上。推送前会先向 Gitee 核实仓库确实是私有的，公开仓库一律拒绝推。'),
    h('div', { className: 'ab-flex', style: { alignItems: 'center' } },
      h('label', { className: 'ab-small', style: { display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: form.enabled, onChange: set('enabled') }), '每天自动备份并推送'),
      form.enabled ? h('span', { className: 'ab-small ab-muted' }, '下次：' + (s && s.nextAt ? String(s.nextAt).slice(0, 16).replace('T', ' ') : '到点就跑')) : null),
    webdav
      ? h('div', null,
        h('div', { className: 'ab-flex', style: { marginTop: 10 } },
          Field('服务器地址', 'webdavUrl', 'https://dav.jianguoyun.com/dav/')),
        h('div', { className: 'ab-flex', style: { marginTop: 8 } },
          Field('用户名', 'webdavUsername', '坚果云账号邮箱 / WebDAV 用户名'),
          Field('密码/应用授权码', 'webdavPassword', s && s.remote && s.remote.webdav && s.remote.webdav.hasPassword ? '已保存，留空就不改' : '坚果云：账户信息 → 安全选项 → 添加应用密码', 'password')),
        h('div', { className: 'ab-small ab-muted', style: { marginTop: 6 } }, '会自动在服务器根目录创建 aurabot-backups 文件夹；填到已有文件夹也可以。'),
        h('label', { className: 'ab-small', style: { display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer', marginTop: 10 } },
          h('input', { type: 'checkbox', checked: form.webdavConfigOnly, onChange: set('webdavConfigOnly') }), '仅备份配置与数据文件（不含画作、表情、截图等媒体）'),
        h('div', { className: 'ab-small ab-muted', style: { marginTop: 4, lineHeight: 1.7 } },
          '勾选后打包 config.json、人格、记忆库、日记/心情、模块配置、聊天流水和当前工作区 DSH 会话；不包含画作 imagegen、表情 stickers、B站截图 bili-shots、抖音资料、语音缓存、市场模块代码、日志和缓存。上传的 zip 会明显更小；远端保留份数对完整备份和仅配置备份分别计算。'))
      : h('div', null,
        h('div', { className: 'ab-flex', style: { marginTop: 10 } },
          Field('Gitee 用户名', 'owner', '如 gitee.com/小鱼 里的「小鱼」'),
          Field('仓库名（私有）', 'repo', '如 aurabot-backup，没有会自动建'),
          Field('分支（一般不用改）', 'branch', 'master')),
        h('div', { className: 'ab-flex', style: { marginTop: 8 } },
          Field('Gitee 私人令牌', 'token', s && s.remote && s.remote.hasToken ? '已保存，留空就不改' : '下面第 2 步生成的那串', 'password')),
        h('div', { className: 'ab-flex', style: { marginTop: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('label', { className: 'ab-small', style: { display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: form.autoCreate, onChange: set('autoCreate') }), '仓库不存在时自动建（建的就是私有，推荐开）'),
          h('label', { className: 'ab-small', style: { display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: form.forceOverwrite, onChange: set('forceOverwrite') }), '允许覆盖已有内容的仓库'))),
    h('div', { className: 'ab-flex', style: { marginTop: 8 } },
      Field('每天几点备份', 'time', '如 03:30'),
      Field('远端留几份', 'keep', '如 7')),
    h('div', { className: 'ab-flex', style: { marginTop: 10, alignItems: 'center' } },
      h('span', { className: 'ab-flex' },
        h(Btn, { small: true, kind: 'primary', disabled: running, onClick: async () => after(await call('/backup/remote/config', saveBody())) }, '保存设置'),
        h(Btn, { small: true, disabled: running, onClick: async () => { if (!await confirmAction('现在就把最新备份推到 ' + (webdav ? 'WebDAV' : 'Gitee') + '？（不会重新打包，推 backups 里最新的一份）')) return; after(await call('/backup/push')) } }, running ? '推送中…' : '立即推送'))),
    job && job.error ? h('div', { className: 'ab-note err', style: { marginTop: 10 } }, '推送失败：' + job.error) : null,
    job && job.result ? h('div', { className: 'ab-small ab-muted', style: { marginTop: 10 } }, '上次推送：' + job.result.message) : null,
    webdav ? h('div', { style: { marginTop: 14 } },
      h('div', { className: 'ab-section-title' }, '从 WebDAV 恢复'),
      h('div', { className: 'ab-flex' },
        h(Btn, { small: true, disabled: remoteBusy || restoring, onClick: loadRemote }, remoteBusy ? '读取中…' : '拉取备份列表')),
      remoteFiles === null
        ? h('div', { className: 'ab-muted ab-small', style: { marginTop: 6 } }, '点「拉取备份列表」读取远端 aurabot-backups 里的备份。')
        : remoteFiles.length === 0
          ? h('div', { className: 'ab-muted ab-small', style: { marginTop: 6 } }, '远端 aurabot-backups 里还没有备份。')
          : h('div', { style: { marginTop: 8 } }, remoteFiles.map((name) => h('div', { key: name, className: 'ab-flex', style: { alignItems: 'center', padding: '5px 0', borderTop: '1px solid var(--ab-line)' } },
            h('span', { className: 'ab-small', style: { flex: 1, minWidth: 0, wordBreak: 'break-all' } }, (name.startsWith('aurabot-config-') ? '仅配置 · ' : '') + name),
            h(Btn, { small: true, disabled: restoring, onClick: () => restoreRemote(name) }, restoring ? '拉取中…' : '拉回并恢复'))))) : null,
    h('details', { open: webdav ? !(s && s.remote && s.remote.webdav && s.remote.webdav.hasPassword) : !(s && s.remote && s.remote.hasToken), style: { marginTop: 10 } },
      h('summary', { className: 'ab-small', style: { cursor: 'pointer' } }, webdav ? '📖 WebDAV 怎么填（点这里收起）' : '📖 第一次用？跟着下面 4 步做（点这里收起）'),
      webdav
        ? h('div', { className: 'ab-small ab-muted', style: { marginTop: 8, lineHeight: 1.8 } },
          h('div', null, h('b', null, '第 1 步 · 服务器地址：'), '坚果云填 https://dav.jianguoyun.com/dav/（带 /dav/，只填域名根目录会 HTTP 410）；其他网盘填 WebDAV 根地址。'),
          h('div', null, h('b', null, '第 2 步 · 用户名和密码/应用授权码：'), '坚果云用户名就是账号邮箱；密码不是登录密码，去网页端「账户信息 → 安全选项 → 添加应用密码」生成一个，填到第二栏。'),
          h('div', null, h('b', null, '第 3 步 · 保存并试推：'), '点「保存设置」，再点「立即推送」。成功后每天按设置时间自动上传，远端按「留几份」清理旧 zip。'),
          h('div', { style: { marginTop: 6 } }, '插件会自动创建 aurabot-backups 文件夹；如果服务器不允许根目录建目录，可以先手动建好再把地址填到该文件夹。'))
        : h('div', { className: 'ab-small ab-muted', style: { marginTop: 8, lineHeight: 1.8 } },
          h('div', null, h('b', null, '第 1 步 · 注册 Gitee：'), '打开 ', h('a', { href: 'https://gitee.com/signup', target: '_blank', rel: 'noreferrer' }, 'gitee.com'), ' 注册一个账号（手机号或邮箱都行，免费的）。'),
          h('div', null, h('b', null, '第 2 步 · 生成令牌：'), '登录后点右上角头像 →「设置」→ 左侧「安全设置」→「私人令牌」→「+ 生成新令牌」，勾选 ', h('b', null, 'projects'), ' 权限后提交，把显示出来的那串字符复制粘贴到上面的「Gitee 私人令牌」里（只显示一次，丢了就重新生成一个）。'),
          h('div', null, h('b', null, '第 3 步 · 安装 git：'), '打开 ', h('a', { href: 'https://git-scm.com/downloads', target: '_blank', rel: 'noreferrer' }, 'git-scm.com/downloads'), '，下载 Windows 版，一路点「下一步」装完，然后重启 DSH。装过的可以跳过。'),
          h('div', null, h('b', null, '第 4 步 · 填上面的表格：'), '「Gitee 用户名」填你个人主页地址 gitee.com/ 后面那串；「仓库名」自己起一个，比如 aurabot-backup；「私人令牌」粘第 2 步的；勾上「每天自动备份并推送」，点「保存设置」。仓库让插件自动建就行（建出来就是私有的）。如果自己在 Gitee 网页上建，右上角「+」→ 新建仓库时务必选 ', h('b', null, '「私有」'), '，不要勾「设置初始化 README」。'),
          h('div', { style: { marginTop: 6 } }, '弄完点一次「立即推送」试试，提示「已推送」就成功了，之后每天都会自动备份。备份超过 95MB 会自动分成若干卷推送（文件名带 .part01、.part02…）；恢复时把各卷按顺序合并回一个 zip 再导入——Windows 命令示例：copy /b aurabot-backup-xxx.zip.part01+aurabot-backup-xxx.zip.part02+… 完整的.zip')),
    h('div', { className: 'ab-small ab-muted', style: { marginTop: 10 } }, webdav ? 'WebDAV 密码只存在本机配置里，不会展示；推送由插件直接上传，不经过第三方。' : '令牌只存在本机配置里，不会上传；推送走电脑上装的 git。有报错看上面的红字，一般都是令牌权限没勾对或 git 没装。')))
}

/** 备份：打包数据目录，换电脑时导入，重启 DSH 后换上。 */

function Backup({ toast, st }) {
  const [s, setS] = useState(null)
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const fileRef = useRef(null)
  const load = () => get('/backup/state').then(setS)
  useEffect(() => { load() }, [])
  const running = Boolean(s && s.job && s.job.running)
  useEffect(() => {
    if (!running) return
    const t = setInterval(load, 1000)
    return () => clearInterval(t)
  }, [running])
  const call = (p, body = {}) => fetch(API + p, { method: 'POST', headers: { 'x-aurabot-backup': '1', 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json())
  const after = (r) => { toast(r.ok ? (r.message || ('备份已导入（' + r.files + ' 个文件），重启 DSH 后换上')) : r.message, r.ok ? 'ok' : 'err'); load() }
  const upload = async (file) => {
    if (!file) return
    if (!await confirmAction('导入「' + file.name + '」？\n\n重启 DSH 后，这台电脑上的配置、记忆、人设等会被备份里的内容替换，原来的文件留在 backups 文件夹。')) return
    setBusy(true)
    try { after(await fetch(API + '/backup/upload', { method: 'POST', headers: { 'x-aurabot-backup': '1' }, body: file }).then((r) => r.json())) } catch (e) { toast(e.message) } finally { setBusy(false) }
  }
  const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB')
  const job = s && s.job
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '备份', desc: '把配置、记忆、人设、表情、模块和ta的数据打成一个文件，放到新电脑上恢复。' },
      h('div', { className: 'ab-note warn', style: { marginBottom: 10 } }, '备份文件里有账号凭证和聊天记录，别发给别人，也别传到公开的地方。'),
      h('div', { className: 'ab-flex' },
        h(Btn, { small: true, kind: 'primary', disabled: running, onClick: async () => { after(await call('/backup/create')) } }, running ? '打包中 ' + (job.done || 0) + ' / ' + (job.total || '…') : s?.localGit ? '备份到本地 Git' : '创建 ZIP 备份'),
        h(Btn, { small: true, onClick: async () => { const r = await call('/backup/open'); toast(r.message, r.ok ? 'ok' : 'err') } }, '打开备份文件夹')),
      job?.revision ? h('div', { className: 'ab-small ab-muted', role: 'status' }, '本地 Git 已保存 · ' + job.revision) : null,
      job?.gitError ? h('div', { className: 'ab-note warn', role: 'status' }, 'ZIP 已保存，本地 Git 提交失败：' + job.gitError) : null,
      job && job.error ? h('div', { className: 'ab-note err', style: { marginTop: 10 } }, '备份失败：' + job.error) : null,
      job && job.result ? h('div', { className: 'ab-small ab-muted', style: { marginTop: 10 } }, '刚生成：' + job.result.name + '，' + job.result.files + ' 个文件' + (job.result.skipped.length ? '；有 ' + job.result.skipped.length + ' 个文件没能带上：' + job.result.skipped.slice(0, 5).join('、') : '')) : null,
      s && s.list.length ? h('div', { style: { marginTop: 10 } }, s.list.slice(0, 8).map((b) => h('div', { key: b.name, className: 'ab-small' }, b.name + ' · ' + size(b.bytes)))) : null),
    h(RemoteBackup, { toast, st, onRestored: load }),
    h(Card, { title: '恢复', desc: '在新电脑上先装好 DSH 和 Aurabot，再把备份拖进来。重启 DSH 后自动换上设置和数据、重新下载市场模块、放回聊天会话，原来的文件留在 backups 文件夹。' },
      s && s.modules && s.modules.length ? h('div', { className: 'ab-small ab-muted', style: { marginBottom: 8 } }, '还没装回来的模块：' + s.modules.join('、') + '（下次启动再试）') : null,
      s && s.pending ? h('div', { className: 'ab-note warn' }, '已导入 ' + s.pending.files + ' 个文件（备份于 ' + String(s.pending.createdAt || '').slice(0, 16).replace('T', ' ') + '），重启 DSH 后换上。',
        h('div', { style: { marginTop: 8 } }, h(Btn, { small: true, kind: 'ghost', onClick: async () => { after(await call('/backup/cancel')) } }, '取消恢复'))) : [
        h('input', { key: 'f', ref: fileRef, type: 'file', accept: '.zip', style: { display: 'none' }, onChange: (e) => { upload(e.target.files[0]); e.target.value = '' } }),
        h('div', { key: 'b', className: cx('ab-drop', over && 'over'), onClick: () => fileRef.current && fileRef.current.click(),
          onDragOver: (e) => { e.preventDefault(); setOver(true) }, onDragLeave: () => setOver(false),
          onDrop: (e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files[0]) } }, busy ? '导入中…' : '把备份 zip 拖到这里，或点这里选择文件'),
        h('div', { key: 'p', className: 'ab-flex', style: { marginTop: 10 } },
          h('input', { className: 'ab-input', placeholder: '文件很大时填完整路径，如 D:\\aurabot-backup.zip', value: path, onChange: (e) => setPath(e.target.value) }),
          h(Btn, { small: true, disabled: busy || !path.trim(), onClick: async () => { if (!await confirmAction('导入这个备份？重启 DSH 后会替换这台电脑上的数据。')) return; setBusy(true); try { after(await call('/backup/restore-path', { path })) } finally { setBusy(false) } } }, '导入')),
      ]),
    h(Card, { title: '不会带过去的', desc: '这些要在新电脑上重新弄一下。' },
      h('div', { className: 'ab-small ab-muted' }, 'DSH 自己的设置和模型密钥、各平台协议端的登录、聊天工作区以外的 DSH 会话；模块里的浏览器登录要重新扫码；日志和缓存不备份；翻唱环境和桌宠的 Electron 要重新安装；数据目录以外的路径（比如 ffmpeg、本地图片文件夹）在新电脑上要重新填。')))
}

/** 浏览器：需要浏览器的功能（逛网页 / 刷抖音 / 小红书 / 小黑盒验证）走哪个浏览器。 */

function Browser({ draft, setDraft, st }) {
  const f = useField(draft, setDraft)
  const plugin = st.modules?.find(m => m.id === 'browser')
  const on = (draft.browser && draft.browser.useDshSidebar) === true
  const [found, setFound] = useState(null)
  const [scan, rescan] = useState(0)
  useEffect(() => {
    let active = true
    setFound(null)
    get('/panel/browser' + (scan ? '?refresh=1' : '')).then(status => { if (active) setFound(status) })
      .catch(() => { if (active) setFound({ found: false, candidates: [], message: '读取失败' }) })
    return () => { active = false }
  }, [plugin?.running, plugin?.serviceState, st.config.browser?.executablePath, scan])
  const list = (found && found.candidates) || []
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '浏览器配置引导' },
      h('ol', { className: 'ab-tool-guide' },
        h('li', null, h('strong', null, '检测本机浏览器'),
          h('div', { role: 'status' }, found == null ? '正在检测…' : found.found ? '已找到浏览器' : found.message || '未找到浏览器'),
          found?.path && h('code', { className: 'ab-code' }, found.path)),
        h('li', null, h('strong', null, '选择浏览器'),
          h('p', null, '默认自动寻找本机 Chrome 或 Edge。也可以安装浏览器，或在下方指定程序路径。'),
          h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } },
            h('a', { className: 'ab-btn', href: 'https://www.google.com/chrome/', target: '_blank', rel: 'noreferrer' }, '下载 Chrome'),
            h('a', { className: 'ab-btn', href: 'https://www.microsoft.com/edge/download', target: '_blank', rel: 'noreferrer' }, '下载 Edge')),
          h('label', { className: 'ab-guide-path' }, '浏览器路径',
            f.text('browser.executablePath', { size: 'wide', placeholder: '自动检测' }))),
        h('li', null, h('strong', null, '确认配置'),
          h('p', null, plugin?.running ? '安装浏览器或保存路径后，重新查找可执行文件。页首的服务测试会实际验证浏览器能否启动。' : '启用后可检测本机浏览器。'),
          plugin?.running && h(Btn, { disabled: !found, onClick: () => rescan(n => n + 1) }, '重新查找可执行文件')))),
    h(Card, { title: '运行设置' },
      h(Row, { label: '闲置页面回收（分钟）', hint: '插件打开的页面在此期间没有导航或操作时会自动关闭。' },
        f.num('browser.idleMinutes', { min: 1, max: 1440 })),
      list.length > 1 ? h(Row, { label: '其他候选' }, h('div', { className: 'ab-small ab-muted' }, list.slice(1).map((c) => h('div', { key: c.path }, c.path + '（' + c.source + '）')))) : null),
    h(Card, { title: '使用 DSH 侧边浏览器（不推荐）', right: h(Switch, { on, onChange: (v) => setDraft(setPath(draft, 'browser.useDshSidebar', v)) }),
      desc: '改用 DSH 的共享侧边浏览器。它的登录资料和你电脑上的浏览器不共享，各平台都要在里面重新登录；一般保持关闭即可。' }),
  )
}

/** 安全防护：SSRF 这类内置防护的强度。 */

function Security({ draft, setDraft }) {
  const f = useField(draft, setDraft)
  const mode = (draft.security && draft.security.ssrfMode) || 'strict'
  const unstable = Boolean(draft.update && draft.update.unstable)
  return h('div', { className: 'ab-grid ab-security' },
    h(Card, { title: '更新推送', desc: '插件有新版本时，面板会提示并给出更新命令。' },
      h(Row, { label: '订阅不稳定版本', hint: '默认只接收正式版。开启后也接收 beta 和 rc 测试版，功能可能不稳定。' }, h(Switch, { on: unstable, onChange: (v) => setDraft(setPath(draft, 'update.unstable', v)) }))),
    h(Card, { title: '危险命令确认', right: f.sw('security.dangerConfirm'), desc: '打开后，ta在私聊里要执行终端危险命令（删根目录、格式化、关机、下载后直接执行等）之前，会先私聊问你；你回复「确认」才执行，回复「取消」或 60 秒没回就拦下。默认开；只拦真正致命的命令，普通删除/构建/改文件不受影响。' }),
    h(Card, { title: 'SSRF 防护', desc: '限制 ta 下载图片、语音时能访问哪些地址 —— 防止有人用一条链接诱导 ta 去访问你电脑或内网里的服务（路由器管理页、云服务器的 169.254.169.254、本机端口之类）。' },
      h(Row, { label: '防护强度', hint: '部署在服务器上、或者群里有陌生人时，用「严格」' },
        h(Seg, {
          value: mode,
          onChange: (v) => setDraft(setPath(draft, 'security.ssrfMode', v)),
          options: [{ value: 'strict', label: '严格' }, { value: 'loose', label: '宽松' }],
        })),
      mode === 'strict'
        ? h('div', { className: 'ab-note' }, '严格：解析结果里只要有一个地址落在内网段（10./127./169.254./172.16-31/192.168./100.64-127/fd00::/8 等）就拒绝。最安全；但如果你的代理 DNS 会给公网域名塞一条 IPv6 假地址，正常图片也会被拦下来。')
        : h('div', { className: 'ab-note warn' }, '宽松：只有解析结果全部是内网才拒绝。适合本机开着 fake-ip 代理、DNS 会给公网域名同时返回公网地址和 IPv6 ULA（fd00::/8）的情况。代价是「公网 + 内网混合返回」的域名会被放行 —— 别在服务器上开。'),
      h('div', { className: 'ab-muted ab-small', style: { marginTop: 6 } }, '严格模式下图片老是下不来时，先查一下这个域名是不是解析出了内网地址：nslookup -type=AAAA multimedia.nt.qq.com.cn'),
    ),
    h(Card, { title: '其它内置防护', desc: '这些是固定行为，暂时没有开关。' },
      h('div', { className: 'ab-muted ab-small', style: { whiteSpace: 'pre-wrap' } },
        ['· 只下载 http / https，并限制单张图片大小', '· 只从白名单里的会话收表情', '· 群管操作只认主人，对象不能是主人自己', '· 联动（bridge）默认关闭，开放时必须带密钥', '· 表情的改名 / 删除只对主人开放'].join('\n')),
    ),
  )
}

/** 面板里的调试对话：不经过聊天平台、不写记忆，直接把她说的话显示出来。 */

function DebugChat({ toast }) {
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const say = async () => {
    const t = text.trim()
    if (!t || busy) return
    setMsgs((m) => [...m, { who: 'me', text: t }])
    setText('')
    setBusy(true)
    try {
      const r = await post('/debug/say', { text: t })
      setMsgs((m) => [...m, { who: 'her', text: r.ok ? (r.text || '（她这次没说话）') : '✗ ' + (r.message || '出错了') }])
    } catch (error) {
      setMsgs((m) => [...m, { who: 'her', text: '✗ ' + error.message }])
    } finally {
      setBusy(false)
    }
  }
  return h('div', null,
    msgs.length ? h('div', { className: 'ab-list', style: { maxHeight: 340, overflow: 'auto', marginBottom: 8 } },
      msgs.map((m, i) => h('div', { key: i, className: 'ab-li' },
        h('div', { className: 'meta' }, m.who === 'me' ? '你' : '她'),
        h('div', { className: 'body' }, m.text)))) : h(Empty, { icon: '🐳', text: '说点什么试试 —— 比如「在吗」「今天心情怎么样」' }),
    h('div', { className: 'ab-flex', style: { marginTop: 6 } },
      h('input', {
        className: 'ab-input',
        style: { flex: 1 },
        value: text,
        placeholder: '对她说…（回车发送）',
        onChange: (e) => setText(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter') say() },
      }),
      h(Btn, { small: true, kind: 'primary', disabled: busy || !text.trim(), onClick: say }, busy ? '她在想…' : '发送')),
  )
}

function Logs({ st }) {
  const listRef=useRef(null)
  const [items, setItems] = useState(null)
  const [level, setLevel] = useState('all')
  const [needle,setNeedle]=useState('')
  const [failure,setFailure]=useState('')
  const [area, setArea] = useState('')
  const [auto, setAuto] = useState(true)
  const [view, setView] = useState('live')
  const [files, setFiles] = useState([])
  const [file, setFile] = useState('')
  const [lines, setLines] = useState([])
  const load = useCallback(() => get('/logs?limit=400&level=debug&area=' + encodeURIComponent(area)).then(r=>{setItems(r.entries || []);setFailure('')}).catch(()=>setFailure('日志读取失败，请重试。')), [area])
  useEffect(() => { load(); if (!auto) return; const t = setInterval(load, 3000); return () => clearInterval(t) }, [load, auto])
  const openFile = (name) => {
    setFile(name)
    setLines([])
    get('/logs/tail?name=' + encodeURIComponent(name)).then((r) => setLines(r.lines || [])).catch(() => setLines([]))
  }
  useEffect(() => {
    if (view !== 'files') return
    get('/logs/files').then((r) => {
      const list = r.files || []
      setFiles(list)
      if (!file && list[0]) openFile(list[0].name)
    }).catch(() => setFiles([]))
  }, [view])
  const latest=items?.[items.length-1]
  useEffect(()=>{if(auto && listRef.current)listRef.current.scrollTop=0},[auto,latest?.time,latest?.text,view])
  const visible=items?.filter(e=>(level==='all'||e.level===level)&&[e.text,e.area,e.time].join(' ').toLowerCase().includes(needle.trim().toLowerCase()))
  return h('section', { className:'ab-card v2-log-page' },
    h('div', { className: 'ab-log-toolbar' },
      h(Seg, { value: view, onChange: setView, options: [{ value: 'live', label: '实时' }, { value: 'files', label: '文件' }] }),
      view==='live' && h(Seg,{value:level,onChange:setLevel,options:['all','info','warn','error'].map(value=>({value,label:value==='all'?'全部':value.toUpperCase()}))}),
      view==='live' && h('input',{type:'search',className:'ab-input',placeholder:'过滤关键字','aria-label':'过滤关键字',value:needle,onChange:e=>setNeedle(e.target.value)}),
      h(Select, { value: area, onChange: setArea, width: 130, options: [['', '所有模块'], ['core', '核心'], ['modules', '插件管理'], ['chat', '聊天'], ['adapter', '平台适配器'], ['sticker', '表情'], ['voice', '语音'], ['imagegen', '生图'], ['speakup', '搭话']].map(([value, label]) => ({ value, label })) }),
      h('span', { className: 'ab-switch-row' }, h(Switch, { on: auto, onChange: setAuto }), h('span', { className: 'ab-muted ab-small' }, '跟随最新'))),
    failure && h('p',{role:'alert'},failure,h(Btn,{onClick:load},'重试')),
    view === 'files'
      ? h('div', null,
          h('div', { className: 'ab-flex', style: { marginBottom: 8 } },
            h(Select, { value: file, onChange: openFile, width: 260, options: files.map((f) => ({ value: f.name, label: f.name + ' · ' + fmtBytes(f.size) })) }),
            h(Btn, { small: true, kind: 'ghost', onClick: () => file && openFile(file) }, '刷新')),
          lines.length === 0 ? h(Empty, { text: '没有日志文件，或文件还是空的' }) :
            h('div', { className: 'ab-logs', style: { maxHeight: 480, overflow: 'auto' } }, lines.map((line, i) => h('div', { key: i, className: 'ab-log-raw' }, line))))
      : items === null ? h(Empty, { icon: '⏳', text: '加载中…' }) : !visible.length ? h(Empty, { text: '没有符合条件的日志' }) :
        h('div', { className: 'ab-logs',ref:listRef }, visible.slice().reverse().map((e, i) => h(LogLine, { key: i, e }))))
}

export { Song, LocalApi, RemoteBackup, Backup, Browser, Security, DebugChat, Logs }

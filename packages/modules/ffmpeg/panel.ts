export function createFfmpegPanel(React, h, ui, call) {
  return function FfmpegPanel({ toast, running, go, reload }) {
    const [state, setState] = React.useState(null)
    const [busy, setBusy] = React.useState(false)
    const [scan, rescan] = React.useState(0)
    React.useEffect(() => {
      let active = true
      if (running) {
        setState(null)
        call('/ffmpeg/status').then(value => { if (active) setState(value) })
          .catch(error => { if (active) setState({ message: error.message || '检测失败' }) })
      }
      return () => { active = false }
    }, [running, scan])
    const install = async () => {
      setBusy(true)
      try {
        const result = await call('/ffmpeg/install', {})
        if (!result.ok) return toast(result.message || '下载失败', 'err')
        setState({ ...state, path: result.path })
        await reload()
        toast('FFmpeg 已就绪', 'ok')
      } catch (error) { toast(error.message || '下载失败', 'err') }
      finally { setBusy(false) }
    }
    const configure = h(ui.Btn, { onClick: () => go('local', 'ab-ffmpeg-path') }, '配置 FFmpeg 路径')
    const download = h('a', { className: 'ab-btn', href: 'https://ffmpeg.org/download.html', target: '_blank', rel: 'noreferrer' }, '官方下载')
    const found = running && state?.path
    const status = !running ? '插件已停用' : !state ? '正在检测…' : found ? '已找到 FFmpeg' : state.message || '未找到 FFmpeg'
    const canInstall = running && state?.downloadable && !found
    return h(ui.Card, { title: 'FFmpeg 配置引导' },
      h('ol', { className: 'ab-tool-guide' },
        h('li', null, h('strong', null, '检测本机程序'),
          h('div', { role: 'status' }, status),
          found && h('code', { className: 'ab-code' }, state.path)),
        h('li', null, h('strong', null, '选择程序来源'),
          h('p', null, found ? '已自动使用上面的程序。也可以指定其他版本。'
            : canInstall ? '自动下载适合本机的版本并校验，或指定已有的可执行文件。'
            : '可以指定已有程序，或从官网下载后安装。'),
          h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } },
            canInstall && h(ui.Btn, { kind: 'primary', disabled: busy, onClick: install }, busy ? '下载并校验中…' : '自动下载 FFmpeg'),
            configure, download)),
        h('li', null, h('strong', null, '确认配置'),
          h('p', null, running ? '更改路径或安装后，重新检测，再用页首的测试服务按钮验证 FFmpeg。' : '打开插件总开关后即可检测并测试服务。'),
          running && h(ui.Btn, { disabled: busy || !state, onClick: () => rescan(n => n + 1) }, '重新检测'))))
  }
}

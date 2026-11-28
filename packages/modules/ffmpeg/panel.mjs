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
  const configure = h(ui.Btn, { onClick: () => go('local') }, '配置 FFmpeg 路径')
  const download = h('a', { className: 'ab-btn', href: 'https://ffmpeg.org/download.html', target: '_blank', rel: 'noreferrer' }, '官方下载')
  return h(ui.Card, { title: '可执行文件' }, !running
    ? h('div', { className: 'ab-grid' }, h('span', null, '可先指定路径或手动安装，启用后可自动下载和检测。'),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } }, configure, download)) : !state ? '正在检测…' : state.path
    ? h('code', { style: { overflowWrap: 'anywhere' } }, state.path)
    : h('div', { className: 'ab-grid' },
        h('span', null, state.message || '未找到 FFmpeg。可以指定已有程序，或安装后重新检测。'),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } }, configure,
          state.downloadable && h(ui.Btn, { kind: 'primary', disabled: busy, onClick: install }, busy ? '下载并校验中…' : '自动下载 FFmpeg'),
          download,
          h(ui.Btn, { kind: 'ghost', disabled: busy, onClick: () => rescan(n => n + 1) }, '重新检测'))))
}

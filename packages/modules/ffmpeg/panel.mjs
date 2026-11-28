return function FfmpegPanel({ toast }) {
  const [state, setState] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    let active = true
    call('/ffmpeg/status').then(value => { if (active) setState(value) })
    return () => { active = false }
  }, [])
  const install = async () => {
    setBusy(true)
    try {
      const result = await call('/ffmpeg/install', {})
      if (!result.ok) return toast(result.message || '下载失败', 'err')
      setState({ ...state, path: result.path })
      toast('FFmpeg 已就绪', 'ok')
    } finally { setBusy(false) }
  }
  return h(ui.Card, { title: '可执行文件' }, !state ? '正在检测…' : state.path
    ? h('code', { style: { overflowWrap: 'anywhere' } }, state.path)
    : h('div', { className: 'ab-grid' }, h('span', null, state.message || '未找到本机 FFmpeg。'),
        state.downloadable ? h('div', null, h(ui.Btn, { kind: 'primary', disabled: busy, onClick: install }, busy ? '下载并校验中…' : '自动下载 FFmpeg'))
          : '请安装系统提供的 FFmpeg 或在自定义服务中指定路径。'))
}

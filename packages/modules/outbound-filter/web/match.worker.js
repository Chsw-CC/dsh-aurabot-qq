onmessage = ({ data: { patterns, fields } }) => {
  try {
    const regex = patterns.map((p) => p && new RegExp(p, 'iu'))
    const index = regex.findIndex(
      (r) => r && fields.some((text) => r.test(text) || r.test(text.normalize('NFKC'))),
    )
    postMessage(index < 0 ? '未命中规则' : '命中第 ' + (index + 1) + ' 条规则')
  } catch {
    postMessage('有无效规则，发送会暂停')
  }
}

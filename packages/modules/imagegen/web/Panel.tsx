import styles from './panel.css'
import React, { useState, useEffect, useRef, Fragment } from '../../../../client/core/ui/react.ts'
import { post } from '../../../../client/core/api/api.ts'
import { setPath } from '../../../../client/core/ui/format.ts'
import { Btn, Card, Row, Seg, Select, useField } from '../../../../client/core/ui/ui.ts'
import { PaintGallery } from './Gallery.tsx'
import { SchemaField } from '../../../../client/tabs/system/schema-field.ts'

const SPONSOR_BASE = 'https://ntmd.cn/v1'

const SPONSOR_SITE = 'https://ntmd.cn'

function ImageGen({ st, draft, setDraft, toast, reload }) {
  const f = useField(draft, setDraft)
  const c = draft.imageGen
  const [testing, setTesting] = useState('')
  const [results, setResults] = useState({})
  // 「获取模型」按当前服务地址拉 /models；列表只是候选，手填模型名始终可用。
  const [models, setModels] = useState([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const modelSource = `${c.provider}|${c.baseUrl}|${c.apiKeySet ? 1 : 0}`
  useEffect(() => {
    setModels([])
    setModelsError('')
  }, [modelSource])
  const fetchModels = async () => {
    setModelsLoading(true)
    setModelsError('')
    try {
      const r = await post('/image/models', { imageGen: c })
      const list = Array.isArray(r.models) ? r.models : []
      if (r.ok !== true) {
        setModels([])
        setModelsError(r.message || '获取失败')
        toast(r.message || '获取模型失败', 'err')
        return
      }
      setModels(list)
      setModelsError(list.length ? '' : '接口没有返回任何模型')
      toast(
        list.length ? `找到 ${list.length} 个模型，点下面的列表选择` : '接口没有返回任何模型',
        list.length ? 'ok' : 'err',
      )
    } finally {
      setModelsLoading(false)
    }
  }
  const modelField = () => (
    <Fragment>
      <Row label="模型">
        <div className="ab-model-fetch">
          {f.text('imageGen.model', { size: 'wide', placeholder: '例如 Kwai-Kolors/Kolors' })}
          <Btn
            small
            disabled={modelsLoading}
            onClick={fetchModels}
            title="按上面的服务地址和 API Key 拉一次 /models"
          >
            {modelsLoading ? '获取中…' : '获取模型'}
          </Btn>
        </div>
      </Row>
      {models.length ? (
        <Row label="可用模型" hint="点选后填入上面的模型名；也可以继续手动输入">
          <Select
            value={models.includes(c.model) ? c.model : ''}
            options={models.map((id) => ({ value: id, label: id }))}
            width={360}
            placeholder="从获取到的模型里选择"
            onChange={(v) => setDraft(setPath(draft, 'imageGen.model', v))}
          />
        </Row>
      ) : null}
      {modelsError ? (
        <div className="ab-note err" role="alert" style={{ marginTop: -4, marginBottom: 8 }}>
          {'获取模型失败：' + modelsError}
        </div>
      ) : null}
    </Fragment>
  )
  const snapshot = JSON.stringify(c)
  const current = useRef(snapshot)
  current.current = snapshot
  useEffect(() => {
    setResults({})
  }, [snapshot])
  const test = async (id) => {
    const key = id || 'primary'
    const version = snapshot
    setTesting(key)
    setResults((old) => ({ ...old, [key]: { pending: true, message: '正在测试，生图可能需要几分钟…' } }))
    try {
      const r = await post('/image/test', { id, imageGen: c })
      const result =
        current.current !== version
          ? { ok: false, message: '测试期间配置已更改，请重新测试。' }
          : { ok: r.ok === true, message: r.message || (r.ok ? '生图成功' : '测试失败') }
      setResults((old) => ({ ...old, [key]: result }))
      toast(result.message, result.ok ? 'ok' : 'err')
    } finally {
      setTesting('')
    }
  }
  const testButton = (id) => {
    const key = id || 'primary'
    const r = results[key]
    return (
      <div className="ab-flex" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        <Btn small disabled={Boolean(testing)} onClick={() => test(id)}>
          {testing === key ? '测试中…' : '测试生图'}
        </Btn>
        {r ? (
          <span
            className="ab-small"
            role="status"
            style={{
              color: r.pending ? 'var(--ab-warn)' : r.ok ? 'var(--ab-ok)' : 'var(--ab-err)',
              fontWeight: 600,
            }}
          >
            {r.pending ? r.message : (r.ok ? '✓ 测试成功：' : '✗ ') + r.message}
          </span>
        ) : null}
      </div>
    )
  }
  const fallbacks = Array.isArray(c.fallbacks) ? c.fallbacks : []
  const setFallbacks = (next) => setDraft(setPath(draft, 'imageGen.fallbacks', next))
  const setFallback = (i, k, value) =>
    setFallbacks(fallbacks.map((e, j) => (j === i ? { ...e, [k]: value } : e)))
  const moveFallback = (i, step) => {
    const next = fallbacks.slice()
    const j = i + step
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setFallbacks(next)
  }
  const custom = c.custom || {}
  const tab = c.provider
  const isCustom = tab === 'custom'
  const supported = isCustom || tab === 'openai'
  const isPost = custom.method === 'POST'
  const params = Array.isArray(custom.params) ? custom.params : []
  const setParams = (next) => setDraft(setPath(draft, 'imageGen.custom.params', next))
  const setP = (i, k, v) => setParams(params.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  return (
    <div className="ab-grid ab-imagegen-panel">
      <style>{styles}</style>
      <Card
        title="让ta画图"
        right={f.sw('imageGen.enabled')}
        desc="选择图像服务的协议和模型后，可以测试生成效果。"
      >
        <Row label="接口格式">
          <Seg
            value={tab}
            onChange={(provider) => setDraft(setPath(draft, 'imageGen.provider', provider))}
            options={[
              { value: 'openai', label: 'OpenAI 格式' },
              { value: 'custom', label: '自定义接口' },
            ]}
          />
        </Row>
        {!supported ? (
          <p className="ab-note">当前保存的服务类型已停止提供配置，请选择接口格式并核对地址与密钥。</p>
        ) : isCustom ? (
          <div>
            <Row label="请求方式" hint="GET 把参数都拼在地址上；POST 放进请求体">
              <Seg
                value={isPost ? 'POST' : 'GET'}
                onChange={(v) => setDraft(setPath(draft, 'imageGen.custom.method', v))}
                options={[
                  { value: 'GET', label: 'GET' },
                  { value: 'POST', label: 'POST' },
                ]}
              />
            </Row>
            <Row
              label="接口地址"
              hint="可以用 {prompt} {model} {size} {width} {height} {image}（参考图 base64）"
            >
              {f.text('imageGen.custom.url', { size: 'wide', placeholder: 'https://…/{prompt}' })}
            </Row>
            <Row label="API Key" hint="会以 Authorization: Bearer 发出；不需要就留空">
              {f.text('imageGen.apiKey', {
                type: 'password',
                placeholder: c.apiKeySet ? '已保存（不改就留空）' : '没有就留空',
              })}
            </Row>
            <div className="ab-parameter-heading">
              <b>{isPost ? '请求体参数' : 'URL 参数'}</b>
              <small>
                {
                  '参数名和值都自己填；值里可以用 {prompt}、{image}（参考图 base64）；参考图需配置 {image} 才能使用'
                }
              </small>
            </div>
            {params.length ? (
              params.map((p, i) => (
                <div key={i} className="ab-parameter-pair">
                  <input
                    className="ab-input"
                    value={p.key || ''}
                    placeholder="参数名，如 model"
                    onChange={(e) => setP(i, 'key', e.target.value)}
                  />
                  <input
                    className="ab-input"
                    style={{ flex: 1 }}
                    value={p.value || ''}
                    placeholder="值，可以用 {prompt}"
                    onChange={(e) => setP(i, 'value', e.target.value)}
                  />
                  <Btn small onClick={() => setParams(params.filter((_, j) => j !== i))}>
                    删
                  </Btn>
                </div>
              ))
            ) : (
              <div className="ab-muted ab-small" style={{ marginBottom: 6 }}>
                还没有参数 —— 比如 model=flux-anime、width=1080、height=1920、nologo=true
              </div>
            )}
            <div className="ab-flex" style={{ marginBottom: 10 }}>
              <Btn small onClick={() => setParams([...params, { key: '', value: '' }])}>
                ＋ 加一个参数
              </Btn>
            </div>
            {isPost ? (
              <Row label="请求体格式">
                <Seg
                  value={custom.bodyType === 'form' ? 'form' : 'json'}
                  onChange={(v) => setDraft(setPath(draft, 'imageGen.custom.bodyType', v))}
                  options={[
                    { value: 'json', label: 'JSON' },
                    { value: 'form', label: '表单' },
                  ]}
                />
              </Row>
            ) : null}
            <Row label="取值路径" hint="接口直接回图片就留空；回 JSON 时填地址字段">
              {f.text('imageGen.custom.responsePath', {
                size: 'wide',
                placeholder: '如 data.0.url（留空自动找）',
              })}
            </Row>
          </div>
        ) : (
          <div>
            <Row label="服务地址" hint="一般以 /v1 结尾">
              <SchemaField
                field={{
                  key: 'baseUrl',
                  label: '服务地址',
                  type: 'string',
                  role: 'link',
                  default: SPONSOR_BASE,
                }}
                value={c.baseUrl}
                onChange={(value) => setDraft(setPath(draft, 'imageGen.baseUrl', value))}
              />
            </Row>
            <Row label="API Key" hint="只存在本机，不会显示出来">
              {f.text('imageGen.apiKey', {
                type: 'password',
                placeholder: c.apiKeySet ? '已保存（不改就留空）' : '没有就留空',
              })}
            </Row>
            {modelField()}
          </div>
        )}
        <div className="ab-muted ab-small">
          测试会实际生成图片，可能消耗额度；使用当前页面配置，不自动切换或发送到聊天。
        </div>
        {supported && testButton('')}
        <Row
          className="ab-media-preference"
          label="生图失败自动切换"
          hint="接口出错时依次尝试备用服务，并发送提示词和参考图。下载图片失败时停止。"
        >
          {f.sw('imageGen.fallbackEnabled')}
        </Row>
        <div className="ab-parameter-heading">
          <b>备用接口与模型（从上到下为优先级）</b>
        </div>
        {fallbacks.map((e, i) => (
          <div key={e.id} className="ab-note" style={{ marginBottom: 8 }}>
            <div className="ab-parameter-pair">
              <b>{'备用 ' + (i + 1)}</b>
              <Btn small disabled={i === 0} onClick={() => moveFallback(i, -1)}>
                上移
              </Btn>
              <Btn small disabled={i === fallbacks.length - 1} onClick={() => moveFallback(i, 1)}>
                下移
              </Btn>
              <Btn small onClick={() => setFallbacks(fallbacks.filter((_, j) => j !== i))}>
                删除
              </Btn>
            </div>
            {e.provider !== 'openai' ? (
              <p className="ab-note">旧备用接口已停用，可删除并添加新的服务地址。</p>
            ) : (
              <Fragment>
                <Row label="服务地址">
                  <input
                    className="ab-input"
                    value={e.baseUrl || ''}
                    placeholder="https://example.com/v1"
                    onChange={(event) => setFallback(i, 'baseUrl', event.target.value)}
                  />
                </Row>
                <Row label="API Key">
                  <input
                    className="ab-input"
                    type="password"
                    value={e.apiKey || ''}
                    placeholder={e.apiKeySet ? '已保存' : '没有就留空'}
                    onChange={(event) => setFallback(i, 'apiKey', event.target.value)}
                  />
                </Row>
              </Fragment>
            )}
            <Row label="模型">
              <input
                className="ab-input"
                value={e.model || ''}
                placeholder="模型名称"
                onChange={(event) => setFallback(i, 'model', event.target.value)}
              />
            </Row>
            {testButton(e.id)}
          </div>
        ))}
        <Btn
          small
          onClick={() =>
            setFallbacks([
              ...fallbacks,
              { id: crypto.randomUUID(), provider: 'openai', baseUrl: '', apiKey: '', model: '' },
            ])
          }
        >
          ＋ 添加备用接口 / 模型
        </Btn>
        <Row
          className="ab-media-preference"
          label="默认构图"
          hint="聊天时可另选构图。请选择服务支持的尺寸，自定义接口需填写尺寸占位符。"
        >
          {f.select(
            'imageGen.shape',
            [
              { value: 'her', label: '让ta选择', desc: '未指定时沿用图片尺寸' },
              { value: 'square', label: '方图 1:1（1024 × 1024）' },
              { value: 'portrait', label: '竖图 2:3（1024 × 1536）' },
              { value: 'landscape', label: '横图 3:2（1536 × 1024）' },
              { value: 'wide', label: '宽幅 16:9（1536 × 864）' },
            ],
            { width: 260 },
          )}
        </Row>
        {!c.shape || c.shape === 'her' ? (
          <Row
            label="图片尺寸"
            hint={
              isCustom ? '接口地址 / 参数里可以用 {size} 或 {width}/{height}' : '未指定构图时沿用这个尺寸'
            }
          >
            {f.select(
              'imageGen.size',
              [
                { value: '1024x1024', label: '1024 × 1024', desc: '方图' },
                { value: '768x1024', label: '768 × 1024', desc: '竖图' },
                { value: '1024x768', label: '1024 × 768', desc: '横图' },
                { value: '512x512', label: '512 × 512', desc: '小图，更快' },
                { value: '2048x2048', label: '2K · 2048 × 2048', desc: '2K 方图' },
                { value: '4096x4096', label: '4K · 4096 × 4096', desc: '4K 方图' },
              ],
              { width: 230 },
            )}
          </Row>
        ) : null}
        <Row label="固定风格" hint="每次画都会加在描述前面">
          {f.text('imageGen.stylePrompt', { size: 'wide', placeholder: '例如：柔光、蓝白配色' })}
        </Row>
        <Row
          label="限制生图权限"
          hint="开启时主人和在「会话限制」中获授权的私聊对象可以生图；关闭后允许白名单中的聊天使用。"
        >
          {f.sw('imageGen.ownerOnly')}
        </Row>
        <Row label="允许参考图改画" hint="默认开启，只接受当前聊天收到的图、引用图或图库文件名">
          {f.sw('imageGen.img2img')}
        </Row>
        {!isCustom ? (
          <Row
            label="允许按需生成 GIF"
            hint="接口需支持 GIF。明确说“动图”或“动起来”时才用，普通画图保持静态；默认生成约 1.6 秒短循环，可能更慢、更费额度。"
          >
            {f.sw('imageGen.allowGif', { title: '允许按需生成 GIF' })}
          </Row>
        ) : null}
        <Row
          label="让ta画完自己看一眼"
          hint="开着才把画好的图传给ta看（模型不支持看图时自动不传）；关掉就只回一句「画好了」，不传图"
        >
          {f.sw('imageGen.seeOwn')}
        </Row>
        {isCustom ? (
          <div className="ab-note" style={{ marginTop: 10 }}>
            {
              '例子：地址填 https://image.pollinations.ai/prompt/{prompt}，再加 model=flux-anime、width=1080、height=1920、nologo=true 四个参数，GET 就会请求 …/prompt/<提示词>?model=flux-anime&width=1080&…'
            }
          </div>
        ) : null}
        {!c.enabled ? (
          <div className="ab-note" style={{ marginTop: 10 }}>
            还没开启。填好接口信息、打开右上角开关并保存后，ta就会多一个「画图」能力。
          </div>
        ) : null}
      </Card>
      <PaintGallery draft={draft} setDraft={setDraft} toast={toast} />
    </div>
  )
}

/** 云备份（Gitee 私有仓库 / WebDAV）：每天到点自动打包，把最新备份推上去，远端只留最近 N 份。 */

export { SPONSOR_BASE, SPONSOR_SITE, ImageGen }

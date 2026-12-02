import React from '../../core/ui/react.ts'
import { BrandMark } from '../../core/ui/brand-mark.ts'
import { useState, useEffect } from '../../core/ui/react.ts'
import { get } from '../../core/api/api.ts'
import { Btn, Card } from '../../core/ui/ui.ts'
import styles from './panel.css'
function About({ st, openLayoutTour }) {
  const [storage, setStorage] = useState('—'),
    [copied, setCopied] = useState(false)
  useEffect(() => {
    let mounted = true
    get('/modules')
      .then((r) => {
        if (mounted && r.dir) setStorage(r.dir.replace(/[\\/]modules[\\/]?$/, ''))
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => setCopied(false), 1600)
      return () => clearTimeout(timer)
    }
  }, [copied])
  const repo = 'https://github.com/aureth-labs/dsh-aurabot-qq-v2'
  const mods = 'https://github.com/shangxueink/dsh-aurabot-qq-market-dev-plugins'
  const gh = (name) => (
    <a key={'gh-' + name} href={'https://github.com/' + name} target="_blank" rel="noreferrer">
      {'@' + name}
    </a>
  )
  // 兜底名单：接口读不到时用这份；平时优先用 /about/contributors 动态拉取（GitHub contributors）
  const fallbackCoders = [
    'accomplish07zrh-eng',
    'baihengaead',
    'RookieApe-tao',
    'GitNekopedia',
    'Chsw-CC',
    'chsw',
    'Emotionana',
    'Nightc-c',
    'Fallen-plum-blossom',
  ]
  const reporters = ['cxin21', 'zhuyi314', '38213063', 'HuaGyuu', 'CYyare', 'yunxirumo', 'XiongYachao']
  const [remote, setRemote] = useState(null)
  useEffect(() => {
    let alive = true
    get('/about/contributors').then((r) => {
      if (alive && r && r.ok && Array.isArray(r.list) && r.list.length) setRemote(r)
    })
    return () => {
      alive = false
    }
  }, [])
  const coders = remote ? remote.list.map((x) => x.login) : fallbackCoders
  // 头像墙每天换一个查询参数，避免浏览器/CDN 按 3 天缓存卡住不更新
  const wallSrc =
    'https://contrib.rocks/image?repo=aureth-labs/dsh-aurabot-qq&v=' + new Date().toISOString().slice(0, 10)
  const kv = (rows) => (
    <div className="ab-kv">
      {rows.flatMap(([k, v]) => [<span key={k}>{k}</span>, <span key={k + '-v'}>{v}</span>])}
    </div>
  )
  const copyGroup = (e) => {
    try {
      navigator.clipboard.writeText('1130575035')
      e.target.textContent = '已复制'
      setTimeout(() => {
        e.target.textContent = '复制'
      }, 1500)
    } catch (error) {}
  }
  // 核心开发者：仓库创建者 + 两位主要贡献者（只展示头像与名字，不标具体模块）
  const devs = ['accomplish07zrh-eng', 'baihengaead', 'RookieApe-tao']
  const dev = (n) => (
    <div key={'dev-' + n} className="ab-dev">
      <div className="av">
        {n.slice(0, 1).toUpperCase()}
        <img
          src={'https://github.com/' + n + '.png?size=96'}
          alt={n}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.display = 'none'
          }}
        />
      </div>
      <div className="who">
        <a className="nm" href={'https://github.com/' + n} target="_blank" rel="noreferrer" title={n}>
          {'@' + n}
        </a>
      </div>
    </div>
  )
  const fold = (title, open, children) => (
    <details className="ab-about-sum">
      <summary>{title}</summary>
      <div className="inner">{children}</div>
    </details>
  )
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      <section className="v2-about">
        <BrandMark size={160} interactive />
        <h2>AuraBot</h2>
        <button
          type="button"
          className="ab-btn sm"
          disabled={!st.version}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(st.version)
              setCopied(true)
            } catch {}
          }}
        >
          <code>{copied ? '已复制' : st.version ? 'v' + st.version : '—'}</code>
        </button>
        <p>住在聊天里的 AI 伙伴</p>
        {/* <small>灵境以太</small> */}
      </section>
      <Card title="控制台导览"><Btn onClick={openLayoutTour}>重新查看导览</Btn></Card>
      <Card title="运行信息">
        {kv([
          [
            '运行时长',
            st.startedAt ? Math.max(0, Math.floor((Date.now() - st.startedAt) / 60000)) + ' 分钟' : '—',
          ],
          ['已装插件数', st.modules?.length ?? '—'],
          ['机器人数', st.connections?.length ?? '—'],
          ['存储位置', storage],
        ])}
      </Card>
      <Card className="ab-about-lead" title="加入我们" desc="交流、报 bug、提代码都在这儿。">
        <div className="ab-flex" style={{ flexWrap: 'wrap', gap: 12 }}>
          <span key="qq" className="ab-about-chip">
            {'QQ 交流群 '}
            <b>1130575035</b>
            <button key="cp" type="button" className="ab-btn sm" onClick={copyGroup}>
              复制
            </button>
          </span>
          <a key="issue" className="ab-btn sm" href={repo + '/issues'} target="_blank" rel="noreferrer">
            报 bug / 提需求
          </a>
          <a key="pr" className="ab-btn sm" href={repo + '/pulls'} target="_blank" rel="noreferrer">
            提代码（PR）
          </a>
          <a key="modpr" className="ab-btn sm" href={mods + '/pulls'} target="_blank" rel="noreferrer">
            提交模块（模块仓库 PR）
          </a>
        </div>
        <p className="ab-muted ab-small" style={{ marginTop: 12 }}>
          提 issue / PR 前先翻一下有没有重复；群里问问题时尽量带上「日志」页的报错和版本号。
        </p>
      </Card>
      <Card className="ab-about-lead" title="核心开发者" desc="从第一行代码到现在，主要靠这三位在写。">
        <div className="ab-devs">{devs.map(dev)}</div>
        <p className="ab-muted ab-small" style={{ marginTop: 12, marginBottom: 0 }}>
          仓库现由 aureth-labs 组织维护，由 @accomplish07zrh-eng 创建；点名字进 GitHub
          主页，其余帮忙的见下面「贡献者」。
        </p>
      </Card>
      {fold(
        '贡献者（' + (coders.length + reporters.length) + ' 人）',
        false,
        <div>
          <a
            key="wall"
            className="ab-contrib"
            href={repo + '/graphs/contributors'}
            target="_blank"
            rel="noreferrer"
            title="在 GitHub 上查看贡献者列表"
          >
            <img
              src={wallSrc}
              alt="贡献者头像墙"
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </a>
          <p className="ab-muted ab-small" style={{ marginTop: 0, marginBottom: 12 }}>
            上面这排头像由 contrib.rocks
            按提交记录自动更新（地址每天换一次，避免被浏览器缓存卡住）；下面「写代码的」名单从 GitHub
            contributors 实时拉取，读不到时用内置名单兜底。
          </p>
          <div style={{ marginBottom: 8 }}>
            <b style={{ fontSize: 13 }}>写代码的</b>
          </div>
          <div className="ab-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
            {coders.map((n) => (
              <span key={n} className="ab-pill">
                {gh(n)}
              </span>
            ))}
          </div>
          <div style={{ margin: '12px 0 8px' }}>
            <b style={{ fontSize: 13 }}>报问题、提建议的</b>
          </div>
          <div className="ab-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
            {reporters.map((n) => (
              <span key={n} className="ab-pill">
                {gh(n)}
              </span>
            ))}
          </div>
          <p className="ab-muted ab-small" style={{ marginTop: 12, marginBottom: 0 }}>
            名单来自 GitHub contributors
            与版本说明（CHANGELOG.md）；「导航布局」「群头衔回复过滤」两个社区扩展的思路也做进了面板和聊天中枢，一并谢过。
          </p>
        </div>,
      )}
      {fold(
        '许可与鸣谢',
        false,
        <div>
          {kv([
            ['插件代码', <span key="mit">MIT License（见仓库 LICENSE）</span>],
            ['「大肥鱼」形象', <span key="cc">CC BY-NC-SA 4.0（署名 · 非商业 · 相同方式共享）</span>],
            [
              '参考插件',
              <span key="yuu">
                {gh('Yuuyuko-uu')}
                {' 的 dsh-qq-bridge / speak-up / mood / memory（MIT，只借鉴踩坑经验）'}
              </span>,
            ],
            [
              '其他署名',
              <a key="tp" href="https://aureth-labs.github.io/dsh-aurabot-qq-docs/reference/third-party" target="_blank" rel="noreferrer">第三方声明与致谢</a>,
            ],
          ])}
        </div>,
      )}
      <nav className="ab-flex v2-about-links" aria-label="项目链接">
        {[
          ['GitHub', repo],
          ['更新日志', 'https://github.com/aureth-labs/dsh-aurabot-qq-docs/blob/main/CHANGELOG.md'],
          ['问题反馈', repo + '/issues'],
          ['开源许可', repo + '/blob/beta/LICENSE'],
        ].map(([label, path]) => (
          <a key={label} href={path} target="_blank" rel="noreferrer">
            {label}
          </a>
        ))}
        <a href={mods} target="_blank" rel="noreferrer">
          模块仓库
        </a>
        <a href="https://aureth-labs.github.io/dsh-aurabot-qq-docs/" target="_blank" rel="noreferrer">
          用户手册
        </a>
      </nav>
    </div>
  )
}

export { About }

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
  const repo = 'https://github.com/aureth-labs/dsh-aurabot-qq'
  const mods = 'https://github.com/shangxueink/dsh-aurabot-qq-market-dev-plugins'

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
  const [remote, setRemote] = useState(null)
  const [wallFailed, setWallFailed] = useState(false)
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

  const wallSrc =
    'https://contrib.rocks/image?repo=aureth-labs/dsh-aurabot-qq&v=' +
    new Date().toISOString().slice(0, 10)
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
      </section>
      <Card title="运行信息">
        {kv([
          [
            '运行时长',
            st.startedAt
              ? Math.max(0, Math.floor((Date.now() - st.startedAt) / 60000)) + ' 分钟'
              : '—',
          ],
          ['已装插件数', st.modules?.length ?? '—'],
          ['机器人数', st.connections?.length ?? '—'],
          ['存储位置', storage],
        ])}
      </Card>
      <Card title="控制台导览" desc="重新查看导览时，可以再次检测并选择迁移本机的 V1 人格卡、记忆、聊天记录、内置服务配置和脚本。">
        <Btn onClick={openLayoutTour}>重新查看导览</Btn>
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
          <a
            key="issue"
            className="ab-btn sm"
            href={repo + '/issues'}
            target="_blank"
            rel="noreferrer"
          >
            报 bug / 提需求
          </a>
          <a key="pr" className="ab-btn sm" href={repo + '/pulls'} target="_blank" rel="noreferrer">
            提代码（PR）
          </a>
          <a
            key="modpr"
            className="ab-btn sm"
            href={mods + '/pulls'}
            target="_blank"
            rel="noreferrer"
          >
            提交模块（模块仓库 PR）
          </a>
        </div>
        <p className="ab-muted ab-small" style={{ marginTop: 12 }}>
          提 issue / PR 前先翻一下有没有重复；群里问问题时尽量带上「日志」页的报错和版本号。
        </p>
      </Card>
      <Card className="ab-about-lead" title="贡献者">
        {!wallFailed ? (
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
              onError={() => setWallFailed(true)}
            />
          </a>
        ) : (
          <div className="ab-devs">
            {coders.map((n) => (
              <a
                key={'contrib-' + n}
                className="ab-dev"
                href={'https://github.com/' + n}
                target="_blank"
                rel="noreferrer"
                title={n}
                aria-label={n}
              >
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
              </a>
            ))}
          </div>
        )}
      </Card>
      <Card className="ab-about-lead" title="鸣谢与许可">
        <a
          href="https://aureth-labs.github.io/dsh-aurabot-qq-docs/reference/third-party"
          target="_blank"
          rel="noreferrer"
        >
          查看鸣谢与开源许可文档 ↗
        </a>
      </Card>
      <nav className="ab-flex v2-about-links" aria-label="项目链接">
        {[
          ['GitHub', repo + '/tree/v2'],
          ['更新日志', 'https://github.com/aureth-labs/dsh-aurabot-qq-docs/blob/main/CHANGELOG.md'],
          ['问题反馈', repo + '/issues'],
          ['开源许可', repo + '/blob/v2/LICENSE'],
        ].map(([label, path]) => (
          <a key={label} href={path} target="_blank" rel="noreferrer">
            {label}
          </a>
        ))}
        <a href={mods} target="_blank" rel="noreferrer">
          模块仓库
        </a>
        <a
          href="https://aureth-labs.github.io/dsh-aurabot-qq-docs/"
          target="_blank"
          rel="noreferrer"
        >
          用户手册
        </a>
      </nav>
    </div>
  )
}

export { About }

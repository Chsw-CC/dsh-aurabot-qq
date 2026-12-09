import assert from 'node:assert/strict'
import test from 'node:test'
import { describeChanges } from '../../client/core/ui/change-summary.ts'

const plugins = [
  {
    id: 'song',
    name: '翻唱',
    settings: [
      { key: 'root', label: '制作环境目录' },
      { key: 'enabled', label: '开放点歌' },
    ],
  },
  {
    id: 'community/search',
    name: '搜索',
    settings: [{ key: 'token', label: '访问令牌', type: 'password' }],
  },
]
const summarize = (before, after) =>
  describeChanges(before, after, plugins, (id) =>
    id === 'community/search' ? '网页检索' : undefined,
  )

test('首次设置和清除翻唱配置均显示字段名并隐藏路径值', () => {
  const config = { ext: { song: { root: '/private/path' } } }
  for (const [base, draft] of [
    [{}, config],
    [config, {}],
  ]) {
    assert.equal(summarize(base, draft), '翻唱 › 制作环境目录 · 已更改')
  }
})

test('总开关和功能开关分别命名，社区插件沿用显示名并隐藏凭据', () => {
  const config = (value) => ({
    modules: { song: { enabled: value } },
    ext: {
      song: { enabled: value },
      'community/search': { token: value ? 12345 : 54321 },
    },
  })
  assert.equal(
    summarize(config(false), config(true)),
    [
      '翻唱 › 插件总开关：关闭 → 开启',
      '翻唱 › 开放点歌：关闭 → 开启',
      '网页检索 › 访问令牌 · 已更改',
    ].join('\n'),
  )
})

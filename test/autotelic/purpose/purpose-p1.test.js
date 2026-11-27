// 目的引擎配置开关语义：缺省即开、显式 false 不被洗回、nudge 读写一致。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOn, normalize } from '../../../src/core/config/index.ts'
import { purposeConfig } from '../../../packages/modules/purpose/impl/module/index.ts'
import { quietWindowOf, inHourWindow } from '../../../src/core/support/time/time-window.ts'

test('isOn：缺省即开，只有显式 false 才关', () => {
  assert.equal(isOn(undefined), true)
  assert.equal(isOn({}), true)
  assert.equal(isOn({ enabled: null }), true)
  assert.equal(isOn({ enabled: true }), true)
  assert.equal(isOn({ enabled: false }), false)
})

// ---------- 1. purposeConfig 开关语义（纯函数，Q1 拍板：默认开） ----------

test('P1 默认开：ext.purpose.enabled 缺省（undefined）= 开', () => {
  assert.equal(purposeConfig({}).enabled, true, '什么都没配也开（Q1：新装默认开启）')
  assert.equal(purposeConfig({ speakUp: { enabled: true } }).enabled, true, '只配了 speakUp 也开')
  assert.equal(purposeConfig({ ext: { purpose: { minMaterials: 3 } } }).enabled, true, 'ext.purpose 有别的键但没写 enabled = 开')
  // 全局总开关关着时仍不开（这是插件级 enabled，不是 purpose 自己的键，语义不变）
  assert.equal(purposeConfig({ enabled: false }).enabled, false)
})

test('显式 false 尊重，不被默认值洗回', () => {
  const cfg = normalize({ ext: { purpose: { enabled: false } } })
  assert.equal(cfg.ext.purpose.enabled, false, 'normalize 不得把显式 false 洗掉（Q1 实现要点）')
  assert.equal(purposeConfig(cfg).enabled, false, '显式关过 = 保持关')
  // 显式 false 但其它调参仍在：关是关，参数保留
  const cfg2 = normalize({ ext: { purpose: { enabled: false, minMaterials: 5 } } })
  assert.equal(purposeConfig(cfg2).enabled, false)
  assert.equal(purposeConfig(cfg2).minMaterials, 5)
})

// ---------- 2. 追问 nudge 双层 fallback（P1 翻键：读兼容，写入口在 /panel/purpose/config） ----------

test('nudge：ext.purpose.nudge ?? speakUp.nudge ?? true 双层读', () => {
  assert.equal(purposeConfig({}).nudge, true, '两边都没设 = 默认开')
  assert.equal(purposeConfig({ speakUp: { nudge: false } }).nudge, false, '老用户 speakUp.nudge=false 仍生效（迁移不洗）')
  assert.equal(purposeConfig({ speakUp: { nudge: true } }).nudge, true)
  assert.equal(purposeConfig({ speakUp: { nudge: true }, ext: { purpose: { nudge: false } } }).nudge, false, 'ext 覆写位优先（翻键后的写入口）')
  assert.equal(purposeConfig({ speakUp: { nudge: false }, ext: { purpose: { nudge: true } } }).nudge, true, '显式 ext 覆写可重新打开')
})

// ---------- 2.5 醒着窗口边界（用户报障回归：醒着 07~24 不得被当成全天） ----------

test('醒着窗口边界：awakeTo=24 是「到当天结束」不是全天', () => {
  // 用户报障场景：醒着 07~24，安静（睡着）必须是 00:00~07:00，而不是 00:00~00:00（全天/不启用）
  assert.deepEqual(quietWindowOf(7, 24), { quietStart: '00:00', quietEnd: '07:00' })
  // normalize 不钳掉 24：用户设的 7/24 原样落盘
  const cfg = normalize({ speakUp: { awakeFrom: 7, awakeTo: 24 } })
  assert.equal(cfg.speakUp.awakeFrom, 7)
  assert.equal(cfg.speakUp.awakeTo, 24)
  const config = purposeConfig(cfg)
  assert.equal(config.quietStart, '00:00')
  assert.equal(config.quietEnd, '07:00')
  // 行为口径：0~6 点睡着、7~23 点醒着
  const h = (hour) => inHourWindow(new Date(2026, 0, 1, hour).getTime(), 7, 24)
  assert.equal(h(0), false, '0 点睡着')
  assert.equal(h(6), false, '6 点睡着')
  assert.equal(h(7), true, '7 点醒着')
  assert.equal(h(23), true, '23 点醒着')
})

test('醒着窗口边界：0/24、24/24、0/0 才是全天（安静 00:00~00:00 = 不启用）', () => {
  assert.deepEqual(quietWindowOf(0, 24), { quietStart: '00:00', quietEnd: '00:00' })
  assert.deepEqual(quietWindowOf(24, 24), { quietStart: '00:00', quietEnd: '00:00' })
  assert.deepEqual(quietWindowOf(0, 0), { quietStart: '00:00', quietEnd: '00:00' })
  // 跨天窗口（9~3）：安静 = 03:00~09:00，别被 24 端点弄坏
  assert.deepEqual(quietWindowOf(9, 3), { quietStart: '03:00', quietEnd: '09:00' })
  // awakeTo=0（跨天另一端）：醒着 7~0 = 7 点到午夜，安静 00:00~07:00
  assert.deepEqual(quietWindowOf(7, 0), { quietStart: '00:00', quietEnd: '07:00' })
})

test('醒着窗口边界：7/23 当天窗口与跨午夜环绕（非 24 端点的 from>to 不受 24 修复影响）', () => {
  // 7~23 是普通当天窗口：安静 = 23:00~07:00（不含 24 端点参与）
  assert.deepEqual(quietWindowOf(7, 23), { quietStart: '23:00', quietEnd: '07:00' })
  // 9~3 跨午夜环绕保持原语义：醒着 9 点到次日 3 点，安静 3 点–9 点
  const config = purposeConfig({ speakUp: { awakeFrom: 9, awakeTo: 3 } })
  assert.equal(config.quietStart, '03:00')
  assert.equal(config.quietEnd, '09:00')
  // 行为口径：环绕窗口 3~8 点睡着、9~23 点与 0~2 点醒着
  const h = (hour) => inHourWindow(new Date(2026, 0, 1, hour).getTime(), 9, 3)
  assert.equal(h(3), false, '3 点睡着')
  assert.equal(h(8), false, '8 点睡着')
  assert.equal(h(9), true, '9 点醒着')
  assert.equal(h(23), true, '23 点醒着')
  assert.equal(h(0), true, '0 点（次日凌晨）仍醒着')
  assert.equal(h(2), true, '2 点仍醒着')
})


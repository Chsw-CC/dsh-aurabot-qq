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

test('P1 默认开：ext.purpose.enabled 缺省（undefined）= 开', () => {
  assert.equal(purposeConfig({}).enabled, true, '什么都没配也开（Q1：新装默认开启）')
  assert.equal(purposeConfig({ speakUp: { enabled: true } }).enabled, true, '只配了 speakUp 也开')
  assert.equal(
    purposeConfig({ ext: { purpose: { minMaterials: 3 } } }).enabled,
    true,
    'ext.purpose 有别的键但没写 enabled = 开',
  )

  assert.equal(purposeConfig({ enabled: false }).enabled, false)
})

test('显式 false 尊重，不被默认值洗回', () => {
  const cfg = normalize({ ext: { purpose: { enabled: false } } })
  assert.equal(cfg.ext.purpose.enabled, false, 'normalize 不得把显式 false 洗掉（Q1 实现要点）')
  assert.equal(purposeConfig(cfg).enabled, false, '显式关过 = 保持关')

  const cfg2 = normalize({ ext: { purpose: { enabled: false, minMaterials: 5 } } })
  assert.equal(purposeConfig(cfg2).enabled, false)
  assert.equal(purposeConfig(cfg2).minMaterials, 5)
})

test('nudge：ext.purpose.nudge ?? speakUp.nudge ?? true 双层读', () => {
  assert.equal(purposeConfig({}).nudge, true, '两边都没设 = 默认开')
  assert.equal(
    purposeConfig({ speakUp: { nudge: false } }).nudge,
    false,
    '老用户 speakUp.nudge=false 仍生效（迁移不洗）',
  )
  assert.equal(purposeConfig({ speakUp: { nudge: true } }).nudge, true)
  assert.equal(
    purposeConfig({ speakUp: { nudge: true }, ext: { purpose: { nudge: false } } }).nudge,
    false,
    'ext 覆写位优先（翻键后的写入口）',
  )
  assert.equal(
    purposeConfig({ speakUp: { nudge: false }, ext: { purpose: { nudge: true } } }).nudge,
    true,
    '显式 ext 覆写可重新打开',
  )
})

test('醒着窗口边界：awakeTo=24 是「到当天结束」不是全天', () => {
  assert.deepEqual(quietWindowOf(7, 24), { quietStart: '00:00', quietEnd: '07:00' })

  const cfg = normalize({ speakUp: { awakeFrom: 7, awakeTo: 24 } })
  assert.equal(cfg.speakUp.awakeFrom, 7)
  assert.equal(cfg.speakUp.awakeTo, 24)
  const config = purposeConfig(cfg)
  assert.equal(config.quietStart, '00:00')
  assert.equal(config.quietEnd, '07:00')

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

  assert.deepEqual(quietWindowOf(9, 3), { quietStart: '03:00', quietEnd: '09:00' })

  assert.deepEqual(quietWindowOf(7, 0), { quietStart: '00:00', quietEnd: '07:00' })
})

test('醒着窗口边界：7/23 当天窗口与跨午夜环绕（非 24 端点的 from>to 不受 24 修复影响）', () => {
  assert.deepEqual(quietWindowOf(7, 23), { quietStart: '23:00', quietEnd: '07:00' })

  const config = purposeConfig({ speakUp: { awakeFrom: 9, awakeTo: 3 } })
  assert.equal(config.quietStart, '03:00')
  assert.equal(config.quietEnd, '09:00')

  const h = (hour) => inHourWindow(new Date(2026, 0, 1, hour).getTime(), 9, 3)
  assert.equal(h(3), false, '3 点睡着')
  assert.equal(h(8), false, '8 点睡着')
  assert.equal(h(9), true, '9 点醒着')
  assert.equal(h(23), true, '23 点醒着')
  assert.equal(h(0), true, '0 点（次日凌晨）仍醒着')
  assert.equal(h(2), true, '2 点仍醒着')
})

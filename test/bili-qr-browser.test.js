// 扫码登录用的浏览器：Windows 没有 chrome-headless-shell 时优先用 Edge，完整浏览器要补 --headless=new。
import test from 'node:test'
import assert from 'node:assert/strict'

const { browserCandidates } = await import('../src/bili/qr-login.js')

const winEnv = {
  ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)',
  LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
  PATH: 'C:\\Windows\\System32;C:\\Tools',
}

test('Windows 候选里有 Edge，并标记需要 --headless=new', () => {
  const list = browserCandidates({ platform: 'win32', env: winEnv })
  const x86 = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  const edge = list.find((item) => item.bin === x86)
  assert.ok(edge, '应该找到 Program Files (x86) 下的 msedge.exe 候选')
  assert.equal(edge.needsHeadless, true)
  assert.ok(list.some((item) => item.bin === 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'))
})

test('chrome-headless-shell 候选不需要再补 --headless=new', () => {
  const linux = browserCandidates({ platform: 'linux', env: { PATH: '/usr/local/bin:/usr/bin' } })
  const shell = linux.find((item) => item.bin.endsWith('chrome-headless-shell'))
  assert.ok(shell, '应该找到 chrome-headless-shell 候选')
  assert.equal(shell.needsHeadless, false)

  const windows = browserCandidates({ platform: 'win32', env: { PATH: 'C:\\Tools' } })
  const shellExe = windows.find((item) => item.bin.endsWith('chrome-headless-shell.exe'))
  assert.ok(shellExe, 'Windows PATH 里也应该找得到 chrome-headless-shell.exe')
  assert.equal(shellExe.needsHeadless, false)
})

test('BILI_CHROME_BIN 显式指定时排在最前，并按文件名判断要不要无头', () => {
  const explicit = browserCandidates({ platform: 'win32', env: { ...winEnv, BILI_CHROME_BIN: 'D:\\Edge\\msedge.exe' } })
  assert.equal(explicit[0].bin, 'D:\\Edge\\msedge.exe')
  assert.equal(explicit[0].needsHeadless, true)

  const shell = browserCandidates({ platform: 'linux', env: { PATH: '', BILI_CHROME_BIN: '/opt/chrome-headless-shell' } })
  assert.equal(shell[0].bin, '/opt/chrome-headless-shell')
  assert.equal(shell[0].needsHeadless, false)
})

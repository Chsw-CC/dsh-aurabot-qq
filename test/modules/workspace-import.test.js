import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import test from 'node:test'
import { importWorkspaceFile } from '../../packages/modules/chat-tools/import-file.ts'

test('导入下载文件只改工作区副本，同名不覆盖，越界和超限拒绝', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'aura-import-'))
  t.after(() => rm(dir, {recursive:true, force:true}))
  const downloads = join(dir, 'downloads')
  await mkdir(downloads)
  const cfg = {workspaceDir:join(dir,'workspace'), files:{enabled:true,dirs:[downloads],maxMB:1}}
  const original = join(downloads,'reference.png')
  await writeFile(original, 'test image')
  const first = await importWorkspaceFile(cfg,original)
  const second = await importWorkspaceFile(cfg,original)
  assert.notEqual(first,second)
  assert.equal(dirname(first),cfg.workspaceDir)
  await writeFile(first,'edited copy')
  assert.equal(await readFile(original,'utf8'),'test image')
  assert.equal(await readFile(second,'utf8'),'test image')
  await assert.rejects(importWorkspaceFile(cfg,first),/允许发送的目录/)
  await writeFile(original,Buffer.alloc(1024*1024+1))
  await assert.rejects(importWorkspaceFile(cfg,original),/大小/)
})

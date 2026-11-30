import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { consoleListener } from '../../packages/app/panel/system/listener.ts'
import { resolveConsoleHost } from '../../src/core/config/console-addresses.ts'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { availablePort, readConsoleNetwork } from '../../scripts/console-network.mjs'

test('切换网卡后保留本机入口，切回仅本机后关闭局域网入口',async t=>{
  const lan=resolveConsoleHost('0.0.0.0')
  if(lan==='127.0.0.1'){t.skip('需要一张可用的局域网网卡');return}
  let server,dispose
  const webServer={host:'127.0.0.1',protocol:'http:',port:0}
  const bind=async host=>{
    server=createServer((_,res)=>res.end('host'))
    server.listen(webServer.port,host)
    await once(server,'listening')
    Object.assign(webServer,{host,port:server.address().port})
  }
  const close=()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
  await bind(webServer.host)
  const row={options:{name:'@deepseek-ai/dsh-host-webserver',config:{}},fiber:{state:2},
    update:async ({config})=>{await close();await bind(config.host)}}
  const ctx={webServer,get:key=>key==='loader'?{entries:()=>[row]}:undefined,effect:fn=>{dispose=fn()}}
  const listener=consoleListener(ctx,console)
  t.after(async()=>{dispose();await close()})
  const base='http://127.0.0.1:'+webServer.port
  await (await listener.prepare(lan))()
  const r=await fetch(base+'/?token=test',{redirect:'manual'})
  assert.equal(r.status,302)
  assert.equal(r.headers.get('location'),'http://'+lan+':'+webServer.port+'/?token=test')
  assert.equal((await fetch(base+'/',{method:'POST'})).status,403)
  assert.equal(await (await fetch(base)).text(),'host')
  await (await listener.prepare('127.0.0.1'))()
  assert.equal((await fetch(base,{redirect:'manual'})).status,200)
  await assert.rejects(fetch('http://'+lan+':'+webServer.port))
  await assert.rejects(availablePort(lan,webServer.port,webServer.port),/被占用/)
})

test('启动时把通配配置解析为本机网卡，已失效的网卡回退到回环',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'aurabot-console-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const read=async host=>{
    await writeFile(join(dir,'config.json'),JSON.stringify({consoleNetwork:{host}}))
    return (await readConsoleNetwork({AURABOT_DATA_DIR:dir})).host
  }
  assert.equal(await read('0.0.0.0'),resolveConsoleHost('0.0.0.0'))
  assert.equal(await read('192.0.2.244'),'127.0.0.1')
})

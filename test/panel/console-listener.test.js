import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { consoleListener } from '../../packages/app/panel/system/listener.ts'
import { resolveConsoleHost } from '../../src/core/config/console-addresses.ts'
import { launcherNetwork } from '../../scripts/console-network.mjs'

test('AuraBot 只注册自己的登录页，加载与卸载都保留宿主首页', async t=>{
  const host=resolveConsoleHost('0.0.0.0')
  const carrier=createServer((_,res)=>res.end('Harness'))
  carrier.listen(0,host)
  await once(carrier,'listening')
  t.after(()=>new Promise(resolve=>{carrier.close(resolve);carrier.closeAllConnections()}))
  const {port}=carrier.address()
  const routes=new Map([['/', 'DSH']]),disposers=[]
  const ctx={
    webServer:{host,port,protocol:'http:',register(route){
      assert.equal(route.path,'/aurabot/login')
      routes.set(route.path,route)
      return ()=>routes.delete(route.path)
    }},
    get(key){assert.equal(key,'connection');return {authorizeIndex(){return true}}},
    effect(fn){const dispose=fn();if(dispose)disposers.push(dispose)}
  }
  const listener=consoleListener(ctx,console)
  try {
    assert.deepEqual(listener.status(),{host,port})
    assert.equal(routes.get('/'),'DSH')
    assert.ok(routes.has('/aurabot/login'))
    if(host!=='127.0.0.1'){
      const base='http://127.0.0.1:'+port
      const response=await fetch(base+'/aurabot/login',{redirect:'manual'})
      assert.equal(response.headers.get('location'),'http://'+host+':'+port+'/aurabot/login')
      assert.equal((await fetch(base+'/connect',{redirect:'manual'})).status,404)
    }
  } finally {for(const dispose of disposers.reverse()) dispose()}
  assert.deepEqual([...routes.keys()],['/'])
  assert.equal(await (await fetch('http://'+host+':'+port)).text(),'Harness')
})

test('启动器独立读取宿主启动参数',()=>{
  assert.equal(launcherNetwork({AURABOT_DATA_DIR:'an-unrelated-directory'}).host,'127.0.0.1')
  assert.equal(launcherNetwork({DSH_HOST:'10.0.0.10',DSH_PORT:'8787'}).host,'10.0.0.10')
})

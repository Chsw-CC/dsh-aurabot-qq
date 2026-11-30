import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'

/** Point local browser navigation at the authenticated carrier. Never proxy API traffic. */
export function loopbackEntry(host: string, port: number, protocol: string, recover: () => void) {
  const target = new URL(protocol+'//'+(isIP(host) === 6 ? '['+host+']' : host)+':'+port)
  const server = createServer((req,res) => {
    res.setHeader('Connection','close')
    const local = Object.values(networkInterfaces()).some(list => list?.some(ip => ip.address === host))
    if (!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host || '') ||
        !['GET','HEAD'].includes(req.method || '') || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(403); res.end(); return
    }
    if (!local) {
      // The saved interface disappeared (e.g. Wi-Fi disconnected). A reload
      // after the carrier rebinds can still exchange an existing startup URL.
      res.writeHead(503,{'Retry-After':'1','Refresh':'1','Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'})
      res.end('网卡已断开，正在恢复本机控制台。',recover)
      return
    }
    // Concatenate after a fixed authority; never take the target host from the request.
    res.writeHead(302,{Location:target.origin+req.url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
    res.end()
  })
  server.listen({host:'127.0.0.1',port,exclusive:true})
  return server
}

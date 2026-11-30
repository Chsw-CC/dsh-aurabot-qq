import { randomBytes } from 'node:crypto'

function loginForm(invalid: boolean, nonce: string) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>登录 AuraBot</title>
<style nonce="${nonce}">:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}body{min-height:95vh;margin:0;display:grid;place-items:center;background:Canvas;color:CanvasText}main{width:min(25rem,calc(100% - 3rem))}h1{font-size:1.6rem}label{font-weight:600}input,button{box-sizing:border-box;width:100%;padding:.75rem;font:inherit;border:1px solid GrayText;border-radius:.6rem}input{margin:.4rem 0 1rem}button{cursor:pointer;font-weight:600}.error{color:light-dark(#a42828,#ffaaaa)}</style>
<main><h1>登录 AuraBot</h1><p>在运行 DSH 的电脑上，找到启动终端打印的登录链接，粘贴到下方。也可以只填写链接中 token 的值。</p>
${invalid ? '<p class="error" role="alert">登录凭据无效。请使用当前运行实例的启动链接。</p>' : ''}
<form method="get" action="./"><label for="token">DSH 启动链接或令牌</label><input type="password" id="token" name="token" required autocomplete="off" spellcheck="false" autofocus><button>登录控制台</button></form></main>
<script nonce="${nonce}">document.querySelector('form').addEventListener('submit',function(e){const input=this.elements.token;let value=input.value.trim();if(/^https?:/i.test(value)){try{value=new URL(value).searchParams.get('token')||''}catch{value=''}}if(!value){e.preventDefault();input.setCustomValidity('请粘贴含 token 的启动链接或令牌');input.reportValidity()}else input.value=value});document.querySelector('input').oninput=function(){this.setCustomValidity('')}</script></html>`
}

// DSH owns token exchange and signs its own host-bound cookie. The frontend
// still authenticates the index independently on the subsequent request.
export function registerBrowserLogin(ctx) {
  const connection = ctx.get?.('connection')
  if (typeof connection?.authorizeIndex !== 'function') return
  ctx.effect(() => ctx.webServer.register({kind:'exact', path:'/', handler(req,res) {
    if (!['GET','HEAD'].includes(req.method)) {
      res.writeHead(405,{Allow:'GET, HEAD'}); res.end(); return
    }
    const url = new URL(req.url,'http://localhost')
    let showForm = false
    const authenticated = connection.authorizeIndex(req,{
      writeHead(status,headers) {
        showForm = status === 401
        if (!showForm) res.writeHead(status,headers)
      },
      end(body) {
        if (!showForm) { res.end(body); return }
        const nonce = randomBytes(16).toString('base64')
        res.writeHead(401,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'"})
        res.end(req.method === 'HEAD' ? undefined : loginForm(url.searchParams.has('token'),nonce))
      }
    })
    if (authenticated) {
      res.writeHead(302,{Location:'./index.html'+url.search,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
      res.end()
    }
  }}),'aurabot: 控制台登录')
}

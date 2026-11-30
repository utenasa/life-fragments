import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {join,extname} from 'node:path'
import {tmpdir} from 'node:os'

const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
let version=1
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname
  if(!path.startsWith('/life-fragments/'))throw Error()
  const name=path.slice('/life-fragments/'.length)||'index.html'
  assert.match(name,/^[\w./-]+$/);assert.ok(!name.includes('..'))
  let data=await readFile(join('dist',name))
  if(name==='sw.js'&&version===2)data=Buffer.from(data.toString().replace(/const cacheName=prefix\+"[^"]+"/,'const cacheName=prefix+"browser-test-version"'))
  res.writeHead(200,{'Content-Type':mime[extname(name)],'Cache-Control':'no-store'});res.end(data)
 }catch{res.writeHead(404);res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port+'/life-fragments/'
const profile=await mkdtemp(join(tmpdir(),'life-edge-'))
const edge=spawn(process.argv[2]??'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true})
const pause=()=>new Promise(r=>setTimeout(r,150))
async function until(fn, label){
 for(let i=0;i<120;i++){try{const value=await fn();if(value)return value}catch{}await pause()}
 throw Error('Timed out: '+label)
}
let socket
try{
 const port=await until(async()=>(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0],'Edge debugging port')
 const target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page')
 socket=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
 let next=0
 const pending=new Map()
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++next;pending.set(id,m=>m.error?reject(Error(m.error.message)):resolve(m.result));socket.send(JSON.stringify({id,method,params}))})
 const evaluate=async expression=>{const output=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(output.exceptionDetails)throw Error(output.exceptionDetails.exception?.description??output.exceptionDetails.text);return output.result.value}
 const find=label=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim().includes('+JSON.stringify(label)+'))'
 const click=label=>until(()=>evaluate(find(label)+'?.click() ?? !!'+find(label)),label)
 const visible=label=>until(()=>evaluate('document.body.innerText.includes('+JSON.stringify(label)+')&&document.readyState==="complete"'),label)
 await send('Page.enable')
 await send('Network.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true})
 await send('Page.navigate',{url:base})
 await visible('抽一件小家务')
 await until(()=>evaluate('!!navigator.serviceWorker.controller'),'service worker controller')
 const manifest=await send('Page.getAppManifest')
 assert.equal(JSON.parse(manifest.data).display,'standalone')
 assert.equal(await evaluate('document.documentElement.scrollWidth'),390)
 await click('跳过')
 await until(()=>evaluate('!document.querySelector(".onboarding")'),'onboarding saved')
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
 await click('ROLL')
 await visible('约')
 const name=await evaluate('document.querySelector(".hero h2").textContent')
 await send('Page.reload')
 await visible('约')
 assert.equal(await evaluate('document.querySelector(".hero h2").textContent'),name)
 await click('完成')
 await click('记录完成')
 await visible('今日目标已达成')
 await click('花园')
 await visible('1 片新叶')
 await click('设置')
 await visible('离线资源已就绪')
 await evaluate(`(()=>{const native=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{window.exportedBackup=blob.text();return native(blob)};return true})()`)
 await click('导出 JSON')
 const exported=JSON.parse(await evaluate('window.exportedBackup'))
 assert.equal(exported.entries.length,1)
 assert.equal(exported.entries[0].task.name,name)
 const backup=JSON.stringify({...exported,count:3})
 await evaluate(`(()=>{const input=document.querySelector('input[type=file]'),dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(backup)}],'test.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)
 await click('确认恢复')
 await click('今日')
 await visible('1 / 3')
 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
 version=2
 await evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)')
 await visible('新版本已准备好')
 await click('更新应用')
 await until(()=>evaluate('document.readyState==="complete"&&!document.body.innerText.includes("新版本已准备好")&&document.body.innerText.includes("1 / 3")'),'updated shell and retained database')
 assert.ok((await evaluate('caches.keys()')).some(key=>key.endsWith('browser-test-version')))
 console.log('PASS: 390px layout, project subpath, manifest, offline roll and reload, completion, garden, JSON export and restore, Service Worker update, retained IndexedDB')
}finally{
 socket?.close();edge.kill();server.close()
 await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}

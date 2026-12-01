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
const edge=spawn(process.argv[2]??'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true})
const watchdog=setTimeout(()=>{console.error('Browser acceptance timed out');edge.kill();process.exit(1)},65000)
const pause=()=>new Promise(r=>setTimeout(r,150))
async function until(fn, label){
 for(let i=0;i<120;i++){try{const value=await fn();if(value)return value}catch{}await pause()}
 throw Error('Timed out: '+label)
}
let socket
try{
 const port=await until(async()=>(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0],'Edge debugging port')
 const target=await (await fetch('http://127.0.0.1:'+port+'/json/version')).json()
 socket=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
 let next=0
 let sessionId
 const pending=new Map()
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}
 const send=(method,params={})=>new Promise((resolve,reject)=>{
   const id=++next
   const timeout=setTimeout(()=>{pending.delete(id);reject(Error('CDP timed out: '+method))},5000)
   pending.set(id,m=>{clearTimeout(timeout);m.error?reject(Error(m.error.message)):resolve(m.result)})
   socket.send(JSON.stringify({id,method,params,sessionId}))
 })
 const evaluate=async expression=>{const output=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(output.exceptionDetails)throw Error(output.exceptionDetails.exception?.description??output.exceptionDetails.text);return output.result.value}
 const find=label=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim().includes('+JSON.stringify(label)+'))'
 const click=label=>until(()=>evaluate(find(label)+'?.click() ?? !!'+find(label)),label)
 const visible=label=>until(()=>evaluate('document.body.innerText.includes('+JSON.stringify(label)+')&&document.readyState==="complete"'),label)
 const {targetId}=await send('Target.createTarget',{url:'about:blank'})
 const attached=await send('Target.attachToTarget',{targetId,flatten:true})
 sessionId=attached.sessionId
 await send('Page.enable')
 await send('Network.enable')
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true})
 await send('Page.navigate',{url:base})
 console.log('Checking app shell')
 await visible('每日必做')
 await until(()=>evaluate('!!navigator.serviceWorker.controller'),'service worker controller')
 const manifest=await send('Page.getAppManifest')
 assert.equal(JSON.parse(manifest.data).display,'standalone')
 assert.equal(JSON.parse(manifest.data).name,'一点点')
 assert.equal(await evaluate('document.documentElement.scrollWidth'),390)
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
 assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"),'可投入时间')
 const roomButton=await evaluate(`(()=>{const rect=[...document.querySelectorAll('nav button')]
   .find(x=>x.textContent.includes('房间')).getBoundingClientRect()
   return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,height:rect.height}})()`)
 assert.ok(roomButton.height>=44)
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:roomButton.x,y:roomButton.y}]})
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await visible('恢复顺序')
 await click('今天')

 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
 await evaluate("document.querySelector('.daily').open=true")
 await click('开始')
 await visible('暂停')
 await send('Page.reload')
 console.log('Checking offline reload')
 await visible('每日必做')
 await evaluate("document.querySelector('.daily').open=true")
 await visible('暂停')
 await click('完成这一步')
 await visible('装袋')
 console.log('Checking backup round trip')
 await click('设置')
 await evaluate("[...document.querySelectorAll('summary')].find(x=>x.textContent.includes('数据与离线')).parentElement.open=true")
 await visible('离线资源已就绪')
 await evaluate(`(()=>{const native=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{window.exportedBackup=blob.text();return native(blob)};return true})()`)
 await click('导出备份')
 const exported=JSON.parse(await evaluate('window.exportedBackup'))
 assert.equal(exported.version,2)
 assert.equal(exported.chains.find(x=>x.template.id==='D01').steps[0].status,'completed')
 const backup=JSON.stringify({...exported,settings:{...exported.settings,budget:5}})
 await evaluate(`(()=>{window.confirm=()=>true;const input=document.querySelector('input[type=file]'),dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(backup)}],'test.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)
 await click('今天')
 await until(()=>evaluate("document.querySelector('[aria-label=可投入时间]')?.value==='5'"),'restored budget')
 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
 console.log('Checking Service Worker update')
 version=2
 await evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)')
 await visible('新版本已准备好')
 await click('更新应用')
 await until(()=>evaluate("document.readyState==='complete'&&!document.body.innerText.includes('新版本已准备好')&&document.querySelector('[aria-label=可投入时间]')?.value==='5'"),'updated shell and retained database')
 assert.ok((await evaluate('caches.keys()')).some(key=>key.endsWith('browser-test-version')))
 const completeDailyStep="document.querySelector('.daily .stage .actions button:not(.primary)').click()"
 await evaluate("document.querySelector('.daily').open=true")
 for(const label of ['投入垃圾桶','按需补砂']){
  await evaluate(completeDailyStep)
  await until(()=>evaluate("document.querySelector('.daily .stage-label').textContent.includes("+JSON.stringify(label)+")"),label)
 }
 const firstSession=sessionId
 const {targetId:secondTarget}=await send('Target.createTarget',{url:'about:blank'})
 const second=await send('Target.attachToTarget',{targetId:secondTarget,flatten:true})
 sessionId=second.sessionId
 await send('Page.navigate',{url:base})
 await visible('每日必做')
 await evaluate("document.querySelector('.daily').open=true")
 const secondClick=evaluate(completeDailyStep)
 sessionId=firstSession
 await Promise.all([secondClick,evaluate(completeDailyStep)])
 await visible('铲猫砂 · 已完成')
 const eventCount=await evaluate(`new Promise((resolve,reject)=>{
  const request=indexedDB.open('life-fragments')
  request.onerror=reject
  request.onsuccess=()=>{
   const data=request.result.transaction('app').objectStore('app').get('chains-v2')
   data.onerror=reject
   data.onsuccess=()=>{request.result.close();resolve(data.result.events.filter(e=>e.template==='D01').length)}
  }
 })`)
 assert.equal(eventCount,1)

 console.log('PASS: 390px layout, keyboard and touch, subpath, manifest, offline stage and reload, backup restore, Service Worker update, retained IndexedDB and concurrent tabs')
}finally{
 clearTimeout(watchdog);socket?.close();edge.kill();server.closeAllConnections();server.close()
 await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}

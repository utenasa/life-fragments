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
const watchdog=setTimeout(()=>{console.error('Browser acceptance timed out');edge.kill();process.exit(1)},140000)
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
 await visible('每日基本家务')
 await until(()=>evaluate('!!navigator.serviceWorker.controller'),'service worker controller')
 const manifest=await send('Page.getAppManifest')
 assert.equal(JSON.parse(manifest.data).display,'standalone')
 assert.equal(JSON.parse(manifest.data).name,'一点点')
 assert.equal(await evaluate('document.documentElement.scrollWidth'),390)
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
 assert.equal(await evaluate("document.activeElement!==document.body"),true)
 const roomButton=await evaluate(`(()=>{const rect=[...document.querySelectorAll('nav button')]
   .find(x=>x.textContent.includes('房间')).getBoundingClientRect()
   return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,height:rect.height}})()`)
 assert.ok(roomButton.height>=44)
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:roomButton.x,y:roomButton.y}]})
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await visible('已暂停')
 await click('今天')
 const ui=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')')
 const nav=label=>ui(label=>[...document.querySelectorAll('nav button')].find(b=>b.textContent.endsWith(label)).click(),label)
 const button=(text,selector='main')=>until(()=>ui((text,selector)=>{
   const root=document.querySelector(selector)
   const match=root&&[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text)
   if(!match||match.disabled)return false
   match.click()
   return true
 },text,selector),'button '+text)
 const input=(selector,value)=>ui((selector,value)=>{
   const el=document.querySelector(selector)
   Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,String(value))
   el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
 },selector,value)
 const getState=()=>ui(()=>new Promise((resolve,reject)=>{
   const req=indexedDB.open('life-fragments')
   req.onerror=reject
   req.onsuccess=()=>{
     const db=req.result
     const get=db.transaction('app').objectStore('app').get('chains-v2')
     get.onerror=reject
     get.onsuccess=()=>{db.close();resolve(get.result)}
   }
 }))
 const stateIs=(condition,label)=>until(async()=>condition(await getState()),label)
 const expand=title=>ui(title=>{
   const summary=[...document.querySelectorAll('summary')].find(e=>e.textContent.trim()===title)
   if(!summary)throw new Error('Missing section: '+title)
   summary.parentElement.open=true
 },title)
 const active=(s,id)=>s.chains.find(c=>c.template.id===id&&c.done===undefined&&!c.skipped&&!c.cancelled)
 const stage='#opened-chain .stage'
 const part=(code,id)=>until(()=>ui((code,id)=>!!document.querySelector('#opened-chain .stage[data-chain="'+code+'"][data-step="'+id+'"]'),code,id),code+' '+id)
 async function task(id,title){
   await nav('家务')
   await visible('家务')
   await button('家务库','.segmented')
   await input('[aria-label="搜索家务"]',id)
   await until(()=>ui(title=>[...document.querySelectorAll('.task-row')].some(e=>e.firstElementChild?.textContent===title),title),title)
   await ui(title=>[...document.querySelectorAll('.task-row')].find(e=>e.firstElementChild?.textContent===title).click(),title)
   await until(()=>ui(title=>document.querySelector('h1')?.textContent===title,title),title+' detail')
 }
 assert.equal(await ui(()=>document.querySelectorAll('nav button').length),5)
 assert.equal((await getState()).version,4)
 assert.equal((await getState()).settings.rooms['杂物间'].active,false)

 console.log('Checking one-tap cat care and timer through offline reload')
 const cat='main .stage[data-chain="D06"]'
 await button('开始',cat)
 const session=await stateIs(s=>s.labor?.templateId==='D06'&&s.labor,'cat timer')
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
 await send('Page.reload')
 await visible('每日基本家务')
 await stateIs(s=>s.labor?.id===session.id,'cat timer retained offline')
 await button('完成',cat)
 await stateIs(s=>s.events.some(e=>e.template==='D06')&&s.laborRecords.some(r=>r.templateId==='D06'&&r.completed)&&!s.labor,'cat care saved once')
 const catRecords=(await getState()).laborRecords.filter(r=>r.templateId==='D06')
 assert.equal(catRecords.length,1)
 await button('无需处理','main .stage[data-chain="D04"]')
 await stateIs(s=>s.chains.some(c=>c.template.id==='D04'&&c.skipped),'trash skipped')

 console.log('Checking weekly forecast and five-page navigation')
 await nav('家务')
 await button('周计划','.segmented')
 await visible('周目标')
 const count=(await getState()).chains.length
 await button('后一周')
 await visible('预计目标与参考安排')
 assert.equal((await getState()).chains.length,count)
 await nav('房间')
 await ui(()=>[...document.querySelectorAll('.room-grid button')].find(e=>e.firstElementChild.textContent==='杂物间').click())
 await visible('房间已停用')
 await nav('日历')
 await visible('日历')
 await visible('猫咪日常照料')
 await ui(()=>[...document.querySelectorAll('.cal-log-row')].find(e=>e.textContent.includes('猫咪日常照料')).click())
 await input('dialog input[name="minutes"]',2)
 await button('保存记录','dialog')
 await stateIs(s=>s.laborRecords.some(r=>r.templateId==='D06'&&r.adjustedMs===120000),'history edit')
 await visible('2 分钟')
 await button('统计')
 await visible('累计劳动')
 assert.equal(await ui(()=>!!document.querySelector('[aria-label="实际劳动柱状图"]')),true)
 await button('月')
 const eventTotal=(await getState()).events.length
 await button('补录')
 await input('dialog input[name="name"]','补录擦桌')
 await input('dialog input[name="time"]','00:00')
 await input('dialog input[name="minutes"]',1)
 await button('保存记录','dialog')
 await stateIs(s=>s.laborRecords.some(r=>r.title==='补录擦桌'&&r.source==='manual'),'manual calendar entry')
 await visible('补录擦桌')
 await ui(()=>[...document.querySelectorAll('.cal-log-row')].find(e=>e.textContent.includes('补录擦桌')).click())
 await button('删除劳动记录','dialog')
 await button('确认删除记录','dialog')
 await stateIs(s=>!s.laborRecords.some(r=>r.title==='补录擦桌'),'manual entry deleted')
 assert.equal((await getState()).events.length,eventTotal)
 await nav('设置')
 await visible('每周安排')
 await button('调整')
 await visible('每周劳动参考')
 await input('[aria-label="周一参考分钟"]',12)
 await button('保存安排','dialog')
 await stateIs(s=>s.settings.budget[0]===12,'budget saved')

 console.log('Checking laundry progression, continuous labor and equipment wait')
 await ui(()=>{window.confirm=()=>true})
 await task('L01','日常衣物洗烘收纳')
 await button('开始家务','#opened-chain')
 await part('L01','sort')
 const laundrySession=await stateIs(s=>s.labor?.templateId==='L01'&&s.labor,'laundry timer')
 await button('完成阶段',stage)
 await part('L01','wash')
 assert.equal((await getState()).labor.id,laundrySession.id)
 await expand('本批衣物选项')
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('毛巾浴巾')).querySelector('input').click())
 await stateIs(s=>active(s,'L01').towelsIncluded,'towel batch recorded')

 await input(stage+' input[type="number"]',1)
 await button('设备已开始，进入等待',stage)
 await part('L01','washing')
 await stateIs(s=>!s.labor&&active(s,'L01').steps.some(step=>step.status==='waiting')&&s.laborRecords.some(r=>r.id===laundrySession.id),'washer stopped labor')
 await button('确认实际结束',stage)
 await part('L01','transfer')
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('晾干')).querySelector('input').click())
 await stateIs(s=>active(s,'L01').air,'air branch saved')
 await button('开始',stage)
 await input(stage+' input[type="number"]',1)
 await button('设备已开始，进入等待',stage)
 await part('L01','drying')
 await stateIs(s=>!s.labor,'air wait excluded')
 await button('确认实际结束',stage)
 await part('L01','putaway')
 await button('开始',stage)
 await stateIs(s=>s.labor?.stepId==='putaway','putaway timer')
 await button('结束本次劳动，稍后继续',stage)
 await stateIs(s=>!s.labor&&active(s,'L01')&&s.laborRecords.some(r=>r.templateId==='L01'&&!r.completed),'partial labor retained')
 await part('L01','putaway')
 await button('开始',stage)
 await stateIs(s=>s.labor?.stepId==='putaway','new putaway timer')
 await button('完成阶段',stage)
 await stateIs(s=>s.events.some(e=>e.template==='L01')&&s.events.some(e=>e.template==='L05'),'laundry and shared towel batch completed')

 console.log('Checking bed safety, robot coverage and litter safety')
 await task('L02','床品更换及洗烘')
 await button('开始家务','#opened-chain')
 await part('L02','strip')
 assert.equal(await ui(()=>[...document.querySelectorAll('#opened-chain .stage button')].find(b=>b.textContent==='开始').disabled),true)
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('无备用床品')).querySelector('input').click())
 await stateIs(s=>active(s,'L02')?.fallbackBed,'bed fallback saved')
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('睡前')).querySelector('input').click())
 await stateIs(s=>active(s,'L02')?.bedConfirmed,'bed conditions saved')
 const bed=await stateIs(s=>active(s,'L02'),'bed snapshot')
 assert.ok(bed.template.steps.findIndex(x=>x.id==='dress')>bed.template.steps.findIndex(x=>x.id==='drying'))
 for (let index=0;index<bed.template.steps.length;index++){
   const definition=bed.template.steps[index]
   const next=bed.template.steps[index+1]
   await part('L02',definition.id)
   if(!definition.wait&&!(await getState()).labor){
     await button('开始',stage)
     await stateIs(s=>s.labor?.stepId===definition.id,'bed timer '+definition.id)
   }
   if(next?.wait&&!next.passive)await input(stage+' input[type="number"]',1)
   await button(definition.wait?'确认实际结束':next?.wait?'设备已开始，进入等待':'完成阶段',stage)
 }
 await stateIs(s=>s.events.some(e=>e.template==='L02'),'bed completed')

 await task('F01','机器人扫拖')
 await button('开始家务','#opened-chain')
 await part('F01','prepare')
 assert.deepEqual([...new Set((await getState()).settings.robot)].sort(),['主卧','客厅','玄关'].sort())
 await button('地面已整洁，跳过整理',stage)
 await part('F01','launch')
 if(!(await getState()).labor){
   await button('开始',stage)
   await stateIs(s=>s.labor?.stepId==='launch','robot launch timer')
 }
 await input(stage+' input[type="number"]',1)
 await button('设备已开始，进入等待',stage)
 await part('F01','cleaning')
 await stateIs(s=>!s.labor,'robot wait')
 await button('确认实际结束',stage)
 await part('F01','reset')
 await button('开始',stage)
 await stateIs(s=>s.labor?.stepId==='reset','robot cleanup timer')
 await button('完成阶段',stage)
 await stateIs(s=>s.events.some(e=>e.template==='F01'&&e.coverage.length===3),'robot completed')

 await task('P01','彻底更换猫砂')
 await button('开始家务','#opened-chain')
 for (const id of ['prepare','empty','restore','finish']){
   await part('P01',id)
   if(!(await getState()).labor){
     await button('开始',stage)
     await stateIs(s=>s.labor?.stepId===id,'litter timer '+id)
   }
   await button('完成阶段',stage)
 }
 await stateIs(s=>s.events.some(e=>e.template==='P01'),'litter replacement completed')

 console.log('Checking task edits without rewriting existing flows')
 await task('W04','镜子清洁')
 await button('编辑','#opened-chain')
 await input('dialog input[name="name"]','镜面日常清洁')
 await button('保存','dialog')
 await stateIs(s=>s.settings.overrides.W04?.name==='镜面日常清洁','saved task edit')
 await visible('镜面日常清洁')
 await button('编辑','#opened-chain')
 await button('恢复默认流程','dialog')
 await stateIs(s=>!s.settings.overrides.W04,'default flow restored')
 await visible('镜子清洁')

 console.log('Checking theme, backup and version update')
 await nav('设置')
 await input('main select','light')
 await stateIs(s=>s.settings.theme==='light','light theme saved')
 await input('main select','auto')
 await stateIs(s=>s.settings.theme==='auto','system theme saved')
 await input('main select','dark')
 await stateIs(s=>s.settings.theme==='dark','dark theme saved')
 await ui(()=>{
   const native=URL.createObjectURL.bind(URL)
   URL.createObjectURL=blob=>{window.exportedBackup=blob.text();return native(blob)}
   HTMLAnchorElement.prototype.click=function(){}
 })
 await button('导出备份')
 const exported=JSON.parse(await evaluate('window.exportedBackup'))
 assert.equal(exported.version,4)
 assert.equal(exported.settings.theme,'dark')
 await button('清空数据')
 await stateIs(s=>!s.events.length&&s.settings.theme==='auto','cleared without blank page')
 await visible('数据备份')
 await ui(backup=>{
   window.confirm=()=>true
   const el=document.querySelector('input[type=file]'),dt=new DataTransfer()
   dt.items.add(new File([backup],'backup.json',{type:'application/json'}))
   el.files=dt.files
   el.dispatchEvent(new Event('change',{bubbles:true}))
 },JSON.stringify(exported))
 await stateIs(s=>s.events.some(e=>e.template==='D06')&&s.settings.theme==='dark','backup restored')
 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
 version=2
 await evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)')
 await visible('新版本已准备好')
 await button('更新应用')
 await until(()=>evaluate("document.readyState==='complete'&&!document.body.innerText.includes('新版本已准备好')&&document.querySelector('.app')?.dataset.theme==='dark'"),'updated shell and retained database')
 assert.ok((await evaluate('caches.keys()')).some(key=>key.endsWith('browser-test-version')))
 assert.equal(await evaluate('document.documentElement.scrollWidth'),390)
 await send('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:2,mobile:true})
 assert.equal(await evaluate('document.documentElement.scrollWidth'),320)
 console.log('PASS: five tabs, touch, mobile layout, one-stage care, laundry dependencies and labor, calendar, forecast purity, backup, offline reload and update')
}finally{
 clearTimeout(watchdog);socket?.close();edge.kill();server.closeAllConnections();server.close()
 await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}

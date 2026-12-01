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
 await visible('每日必做')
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
 await visible('恢复顺序')
 await click('今天')
 const ui=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')')
 const nav=label=>ui(label=>[...document.querySelectorAll('nav button')].find(b=>b.textContent.endsWith(label)).click(),label)
 const button=(text,selector='main')=>ui((text,selector)=>{
   const button=[...document.querySelector(selector).querySelectorAll('button')].find(b=>b.textContent.trim()===text)
   if(!button||button.disabled)throw new Error('Button unavailable: '+text)
   button.click()
 },text,selector)
 const input=(selector,value)=>ui((selector,value)=>{
   const el=document.querySelector(selector)
   Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value)
   el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
 },selector,String(value))
 const getState=()=>ui(()=>new Promise((resolve,reject)=>{
   const req=indexedDB.open('life-fragments')
   req.onerror=reject
   req.onsuccess=()=>{
     const db=req.result
     const tx=db.transaction('app').objectStore('app').get('chains-v2')
     tx.onerror=reject
     tx.onsuccess=()=>{db.close();resolve(tx.result)}
   }
 }))
 const stateIs=(fn,label)=>until(async()=>fn(await getState()),label)
 const expand=title=>ui(title=>{
   const summary=[...document.querySelectorAll('summary')].find(e=>e.textContent.trim()===title)
   if(!summary)throw new Error('Missing section: '+title)
   summary.parentElement.open=true
 },title)
 const active=(state,id)=>state.chains.find(c=>c.template.id===id&&!c.done&&!c.skipped&&!c.cancelled)
 async function task(id,title){
   await nav('家务')
   await visible('家务库')
   await input('[aria-label="搜索家务"]',id)
   await until(()=>ui(title=>[...document.querySelectorAll('.task-row')].some(e=>e.firstElementChild?.textContent===title),title),title)
   await ui(title=>[...document.querySelectorAll('.task-row')].find(e=>e.firstElementChild?.textContent===title).click(),title)
   await until(()=>ui(title=>document.querySelector('h1')?.textContent===title,title),title+' detail')
 }
 const step=(code,step)=>until(()=>ui((code,step)=>!!document.querySelector('#opened-chain .stage[data-chain="'+code+'"][data-step="'+step+'"]'),code,step),code+' step '+step)
 const stage='#opened-chain .stage'
 assert.equal(await ui(()=>document.querySelector('[aria-label="当前精力"]')),null)
 assert.equal((await getState()).version,3)

 console.log('Checking week preview does not create work')
 await nav('家务')
 await visible('周目标')
 const beforeWeek=(await getState()).chains.map(c=>c.id)
 await button('后一周')
 await visible('预计目标与参考安排')
 assert.deepEqual((await getState()).chains.map(c=>c.id),beforeWeek)
 await button('回到本周')
 await button('前一周')
 await button('后一周')
 assert.equal(await ui(()=>document.body.innerText.includes('预计目标与参考安排')),false)

 console.log('Checking room and task settings')
 await nav('房间')
 await visible('恢复顺序')
 assert.equal(await ui(()=>document.body.innerText.includes('当前工作量')),false)
 await expand('房间配置')
 await ui(()=>document.querySelector('main input[type=checkbox]').click())
 await stateIs(s=>!s.settings.rooms['客厅'].active,'room disabled')
 await ui(()=>document.querySelector('main input[type=checkbox]').click())
 await stateIs(s=>s.settings.rooms['客厅'].active,'room re-enabled')

 console.log('Checking optional skips and task controls')
 await nav('今天')
 await button('抽一件')
 const picked=await stateIs(s=>s.plan.pick&&s.chains.find(c=>c.id===s.plan.pick),'first optional chore')
 const optionalStage='main .stage[data-chain="'+picked.template.id+'"]'
 await button('无需处理',optionalStage)
 await stateIs(s=>s.chains.find(c=>c.id===picked.id)?.skipped&&!s.plan.pick,'optional skipped')
 await button('抽一件')
 await stateIs(s=>s.plan.pick&&s.chains.find(c=>c.id===s.plan.pick)?.template.id!==picked.template.id,'skipped optional did not reappear')
 await button('今天不做了')
 await stateIs(s=>s.plan.ended,'optional ended')
 await visible('今日周期必做')
 await button('恢复推荐')
 await stateIs(s=>!s.plan.ended,'optional resume')

 await task('K04','空气炸锅')
 await expand('执行频率和启用状态')
 await ui(()=>[...document.querySelectorAll('#opened-chain label')].find(e=>e.textContent.includes('启用这项家务')).querySelector('input').click())
 await stateIs(s=>s.settings.disabled.includes('K04'),'task disabled')
 await ui(()=>[...document.querySelectorAll('#opened-chain label')].find(e=>e.textContent.includes('启用这项家务')).querySelector('input').click())
 await stateIs(s=>!s.settings.disabled.includes('K04'),'task enabled')

 console.log('Checking offline timestamp timer and explicit benchmark save')
 await task('W04','镜子')
 await step('W04','0')
 await button('整项计时','#opened-chain')
 await stateIs(s=>s.timer?.status==='running'&&s.timer.target.stepId==='chain','mirror started')
 await button('暂停计时','#opened-chain')
 const paused=await stateIs(s=>s.timer?.status==='paused'&&s.timer,'mirror paused')
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
 await send('Page.reload')
 await visible('每日必做')
 assert.equal((await getState()).timer.id,paused.id)
 await button('返回任务','.active-timer-bar')
 await step('W04','0')
 await button('继续计时','#opened-chain')
 await stateIs(s=>s.timer?.status==='running'&&s.timer.pausedMs>0,'mirror resumed')
 await button('结束计时','#opened-chain')
 await stateIs(s=>s.timer?.status==='review','mirror review')
 await input('.timer-review input',18)
 await button('保存为新的耗时基准','.timer-review')
 await stateIs(s=>s.timerRecords.some(x=>x.minutes===18&&x.savedBaseline)&&!s.timer,'saved 18')
 await visible('预计动手 18 分钟')
 await button('整项计时','#opened-chain')
 await stateIs(s=>s.timer?.status==='running','second timer')
 await button('取消计时','#opened-chain')
 await stateIs(s=>!s.timer,'canceled timer')
 await visible('预计动手 18 分钟')
 for(let index=0;index<3;index++){
   await step('W04',String(index))
   await button('完成这一步',stage)
 }
 await stateIs(s=>s.events.some(x=>x.template==='W04'),'mirror complete')
 await visible('预计动手 18 分钟')
 assert.equal((await getState()).timerRecords.length,1)

 console.log('Checking complete machine chains and safety controls')
 await ui(()=>{window.confirm=()=>true})
 await task('L02','床品更换及洗烘')
 await step('L02','0')
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('无备用床品')).querySelector('input').click())
 await stateIs(s=>active(s,'L02')?.fallbackBed,'no spare bedding')
 for(let index=0;index<2;index++){
   await step('L02',String(index))
   await button('完成这一步',stage)
 }
 await step('L02','2')
 assert.equal(await ui(()=>[...document.querySelectorAll('#opened-chain .stage button')].find(b=>b.textContent==='完成这一步').disabled),true)
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('有时间在睡前')).querySelector('input').click())
 await stateIs(s=>active(s,'L02')?.bedConfirmed,'bed safety confirmation')
 for(const id of ['2','3','5','6','7','8','4','9','10']){
   await step('L02',id)
   if(id==='5'||id==='7')await input(stage+' input[type="number"]',1)
   await button(id==='6'||id==='8'?'确认实际结束':'完成这一步',stage)
 }
 await stateIs(s=>s.events.some(x=>x.template==='L02'),'bed chain completed')

 await task('L01','日常洗衣')
 for(const id of ['0','1','2']){
   await step('L01',id)
   if(id==='2'){
     await input(stage+' input[type="number"]',1)
     await button('开始计时',stage)
     await stateIs(s=>s.timer?.status==='running','work timer before washer')
   }
   await button('完成这一步',stage)
 }
 await step('L01','3')
 await stateIs(s=>s.timer?.status==='review'&&active(s,'L01')?.steps[3].status==='waiting','washer wait ended active timer')
 await button('不更新耗时','.timer-review')
 await button('确认实际结束',stage)
 await step('L01','4')
 await ui(()=>[...document.querySelectorAll('#opened-chain .stage label')].find(l=>l.textContent.includes('需要晾干')).querySelector('input').click())
 await stateIs(s=>active(s,'L01')?.air,'air branch')
 for(const id of ['4','5','6','7','8','9']){
   await step('L01',id)
   if(id==='4')await input(stage+' input[type="number"]',1)
   await button(id==='5'?'确认实际结束':'完成这一步',stage)
 }
 await stateIs(s=>s.events.some(x=>x.template==='L01'),'laundry completed')

 await task('F01','机器人扫拖')
 await step('F01','0')
 await expand('选择本次清扫范围')
 await ui(()=>document.querySelector('#opened-chain .stage details input[type="checkbox"]').click())
 await stateIs(s=>!active(s,'F01')?.batch.includes('玄关'),'robot batch saved')
 for(let batch=0;batch<2;batch++){
   for(const id of ['0','1','2','3','4','5','6','7']){
     await step('F01',id)
     if(id==='4')await input(stage+' input[type="number"]',1)
     await button(id==='5'?'确认实际结束':'完成这一步',stage)
   }
 }
 await stateIs(s=>s.events.some(x=>x.template==='F01'),'robot complete')

 console.log('Checking custom chores, daily extra and backup/reset')
 await nav('家务')
 await button('自定义家务')
 await input('form input[name="name"]','自定义浏览器测试')
 await input('form textarea[name="steps"]','收好桌面。\n擦拭桌面')
 await button('添加家务','form.custom-form')
 await visible('自定义浏览器测试')
 await stateIs(s=>s.settings.custom.some(t=>t.name==='自定义浏览器测试'&&t.steps.length===2),'custom punctuation preserved')
 await task('D01','铲猫砂')
 const litter=(await getState()).chains.find(c=>c.template.id==='D01')
 for(const part of litter.template.steps){await step('D01',part.id);await button('完成这一步',stage)}
 await stateIs(s=>s.events.some(e=>e.template==='D01'&&!e.extra),'daily completed')
 await button('额外做一次','#opened-chain')
 await stateIs(s=>s.chains.some(c=>c.template.id==='D01'&&c.extra),'extra daily created')
 for(const part of litter.template.steps){await step('D01',part.id);await button('完成这一步',stage)}
 const extra=await stateIs(s=>s.events.some(e=>e.template==='D01'&&e.extra)&&s,'extra daily recorded')
 assert.equal(extra.events.filter(e=>e.template==='D01'&&!e.extra).length,1)

 await task('P01','彻底换砂')
 for(const id of ['0','1','2','3','4','5','6']){
   await step('P01',id)
   if(id==='2')assert.equal(await ui(()=>[...document.querySelectorAll('#opened-chain .stage button')].some(b=>b.textContent==='无需处理')),false)
   await button('完成这一步',stage)
 }
 await stateIs(s=>s.events.some(e=>e.template==='P01'),'complete litter replacement')

 await nav('设置')
 await visible('数据备份')
 await input('main select','dark')
 await stateIs(s=>s.settings.theme==='dark','theme saved')
 await ui(()=>{
   const native=URL.createObjectURL.bind(URL)
   URL.createObjectURL=blob=>{window.exportedBackup=blob.text();return native(blob)}
   HTMLAnchorElement.prototype.click=function(){}
 })
 await button('导出备份')
 const exported=JSON.parse(await evaluate('window.exportedBackup'))
 assert.equal(exported.version,3)
 assert.equal(exported.settings.theme,'dark')
 await button('清空数据')
 await stateIs(s=>!s.events.length&&s.settings.theme==='auto','cleared without blank page')
 await visible('设置')
 await ui(backup=>{
   window.confirm=()=>true
   const el=document.querySelector('input[type=file]'),dt=new DataTransfer()
   dt.items.add(new File([backup],'backup.json',{type:'application/json'}))
   el.files=dt.files
   el.dispatchEvent(new Event('change',{bubbles:true}))
 },JSON.stringify(exported))
 await stateIs(s=>s.events.some(e=>e.template==='D01'&&e.extra)&&s.settings.theme==='dark','backup restored')
 await visible('设置')

 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
 console.log('Checking Service Worker update')
 version=2
 await evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)')
 await visible('新版本已准备好')
 await button('更新应用')
 await until(()=>evaluate("document.readyState==='complete'&&!document.body.innerText.includes('新版本已准备好')&&document.querySelector('.app')?.dataset.theme==='dark'"),'updated shell and retained database')
 assert.ok((await evaluate('caches.keys()')).some(key=>key.endsWith('browser-test-version')))
 console.log('PASS: subpath, touch, mobile layout, future week, timing persistence and calibration, chore dependencies and controls, backup, offline reload and service worker update')
}finally{
 clearTimeout(watchdog);socket?.close();edge.kill();server.closeAllConnections();server.close()
 await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}

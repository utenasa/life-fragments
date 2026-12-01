import {useEffect,useState,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {bins,rooms,weekly,rolling,type TaskTemplate} from './catalog.ts'
import {action,activeIndex,all,begin,configureBed,drawOptional,enabled,estimate,frequency,isCritical,open,priority,recommend,recoveryStages,schedule,shift,timing,week,weeklyCount,workloads,type AppState,type ChainInstance} from './engine.ts'
import {dateKey} from './model.ts'
import {transact} from './db.ts'
import {Options} from './options.tsx'
import './style.css'

export type Update = (fn:(s:AppState)=>void|AppState,clearLegacy?:boolean)=>Promise<void>
const tabs=['今天','家务','房间','设置']
const stageStatus:Record<string,string>={locked:'稍后解锁',ready:'可以做',running:'进行中',paused:'已暂停',waiting:'设备运行中',awaiting_confirmation:'等待确认',completed:'已完成',not_needed:'无需处理',cancelled:'已取消'}
const localTime=(time:number)=>new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
function Stage({s,c,update,now,small=false}:{s:AppState;c:ChainInstance;update:Update;now:number;small?:boolean}){
  const i=activeIndex(c)
  const step=c.steps[i], def=c.template.steps[i], next=c.template.steps[i+1]
  const [delay,setDelay]=useState('')
  if(!step)return null
  const {typical,conservative}=estimate(s,c,i)
  const resource=next?.machine==='dryer'&&c.air?'air':next?.machine
  const complete=(verb:'complete'|'already')=>{
    if(next?.wait&&!confirm('确认耗材、设备和下一次处理的时间窗口都已准备好，设备已实际启动？'))return
    void update(x=>action(x,c.id,i,verb,Date.now(),delay?Number(delay):undefined))
  }
  const fire=(verb:Parameters<typeof action>[3])=>void update(x=>action(x,c.id,i,verb,Date.now()))
  const edit=(change:(chain:ChainInstance)=>void)=>void update(x=>{
    const live=x.chains.find(item=>item.id===c.id)
    if(live&&open(live)&&activeIndex(live)===i)change(live)
  })
  const ready=['ready','paused','running'].includes(step.status)
  const noNeed=c.template.category==='optional'||['D04','D05'].includes(c.template.id)
  return <article className="panel stage">
    <div className="eyebrow">{c.scope} · {stageStatus[step.status]}{isCritical(c)?' · 优先续接':''}</div>
    <h3>{c.template.name}</h3>
    <p className="stage-label">{def.label}</p>
    {!def.wait&&<p className="muted">{typical?onTime(typical,conservative):'顺手处理'} · {def.baseline!==undefined?'个人基准':'暂估或并入相邻步骤'}</p>}
    {c.template.id==='D04'&&i===0&&<p>{bins.join('、')}，以及食物垃圾。</p>}
    {c.template.id==='D04'&&<label className="check"><input type="checkbox" checked={s.urgentTrash} onChange={e=>void update(x=>{x.urgentTrash=e.target.checked})}/> 有易腐或有异味垃圾</label>}
    {c.template.id==='L02'&&i<=2&&step.status!=='running'&&<label className="check"><input type="checkbox" checked={!!c.fallbackBed} onChange={e=>edit(live=>configureBed(live,e.target.checked))}/> 无备用床品</label>}
    {c.template.id==='L02'&&i===2&&<label className="check"><input type="checkbox" checked={!!c.bedConfirmed} onChange={e=>edit(live=>{live.bedConfirmed=e.target.checked})}/>{c.fallbackBed?'我确认有足够时间在睡前洗烘并铺回':'我已备好干净床品'}</label>}
    {c.fallbackBed&&<p className="muted">先确认能在睡前洗烘铺回，再拆床。铺回会排在确认干燥之后。</p>}
    {c.template.id==='L01'&&i===4&&<label className="check"><input type="checkbox" checked={!!c.air} onChange={e=>edit(live=>{
      live.air=e.target.checked
      live.template.steps[4].label=e.target.checked?'将湿衣物展开晾晒':'转入烘干机并启动'
      live.template.steps[5].label=e.target.checked?'确认晾干':'等待/确认干燥'
      live.template.steps[9].label=e.target.checked?'收衣架、洗衣用品归位':'清理烘干机滤网、洗衣用品归位'
    })}/> 这批衣物需要晾干</label>}
    {c.template.id==='F01'&&<><p className="muted">本轮已覆盖 {c.covered.join('、')||'暂无'}</p>{i===0&&step.status==='ready'?<details><summary>选择本次清扫范围</summary>
      {c.target.filter(r=>!c.covered.includes(r)).map(r=><label className="check" key={r}><input type="checkbox" checked={c.batch.includes(r)} onChange={e=>edit(live=>{
        if(e.target.checked)live.batch=[...new Set([...live.batch,r])]
        else if(live.batch.length>1)live.batch=live.batch.filter(x=>x!==r)
      })}/>{r}</label>)}</details>:<p className="muted">本次清扫 {c.batch.join('、')}</p>}</>}
    {next?.wait&&<label>设备预计运行（分钟）<input type="number" inputMode="numeric" min="1" max="14400" placeholder={String(s.settings.minutes[resource!]??'按实际填写')} value={delay} onChange={e=>setDelay(e.target.value)}/></label>}
    {step.expectedEndAt!==undefined&&<p className="muted">{now>=step.expectedEndAt?'预计时间已到，请检查实际情况':`约剩 ${Math.ceil((step.expectedEndAt-now)/60000)} 分钟`} · {localTime(step.expectedEndAt)}</p>}
    <div className="actions">
      {ready&&step.status!=='running'&&<button className="primary" onClick={()=>fire('start')}>{step.status==='paused'?'继续':'开始'}</button>}
      {step.status==='running'&&def.interruptible&&<button onClick={()=>fire('pause')}>暂停</button>}
      <button className={!ready?'primary':''} onClick={()=>complete('complete')}>{def.wait?'确认实际结束':'完成这一步'}</button>
      {noNeed&&(c.template.id!=='D04'||i===0)&&!isCritical(c)&&!def.wait&&<button onClick={()=>fire('none')}>无需处理</button>}
      {c.template.id==='D03'&&step.status==='ready'&&(i===1||i===2)&&<button onClick={()=>fire('condition')}>{i===1?'饭碗无需清洗':'猫粮够了'}</button>}
    </div>
    <details><summary>完整家务链</summary>
      <ol>{c.template.steps.map((d,n)=><li key={d.id}>{d.label} · {stageStatus[c.steps[n].status]}{n===i&&ready&&!next?.wait&&<button onClick={()=>complete('already')}>这步已做</button>}</li>)}</ol>
      <p>{c.template.instructions}</p>
      {ready&&!isCritical(c)&&c.startedAt&&def.interruptible&&<label>剩余工作量<input type="range" min="10" max="100" step="10" value={step.remaining*100} onChange={e=>edit(live=>{live.steps[i].remaining=Number(e.target.value)/100})}/>{Math.round(step.remaining*100)}%</label>}
      {!small&&c.template.category!=='daily'&&!isCritical(c)&&!def.wait&&<button onClick={()=>{if(confirm('确认退出？已完成的步骤保留在历史细节中。'))fire('cancel')}}>退出这条家务</button>}
    </details>
  </article>
}
const onTime=(typical:number,upper:number)=>`约 ${Math.max(1,Math.round(typical))}–${upper} 分钟动手`
function Library({items,onStart}:{items:TaskTemplate[];onStart:(t:TaskTemplate)=>void}){
  return <div className="list">{items.map(t=><details key={t.id}><summary>{t.name}<small>{t.frequency}</small></summary><p>{t.instructions}</p><button onClick={()=>onStart(t)}>打开家务链</button></details>)}</div>
}
function App(){
  const [s,setState]=useState<AppState>()
  const [now,setNow]=useState(Date.now())
  const [tab,setTab]=useState(0)
  const [message,setMessage]=useState('')
  const [room,setRoom]=useState('客厅')
  const [focus,setFocus]=useState<string>()
  const [query,setQuery]=useState('')
  const [past,setPast]=useState(0)
  const [drawn,setDrawn]=useState(false)
  const [cached,setCached]=useState(false)
  const [worker,setWorker]=useState<ServiceWorker>()
  async function refresh(at=Date.now()){
    try{const state=await transact(x=>schedule(x,at));setNow(at);setState(state)}
    catch(error){setMessage(error instanceof Error?error.message:'本地数据无法读取')}
  }
  const update:Update=async (fn,clearLegacy)=>{
    try{
      const at=Date.now()
      const x=await transact(x=>schedule(fn(schedule(x,at))||x,at),clearLegacy)
      setState(x);setNow(at);setMessage('')
    }catch(error){setMessage(error instanceof Error?error.message:'保存失败')}
  }
  useEffect(()=>{
    void refresh()
    const handle=setInterval(()=>void refresh(),15000)
    const visible=()=>{if(document.visibilityState==='visible')void refresh()}
    document.addEventListener('visibilitychange',visible)
    window.addEventListener('focus',visible)
    return ()=>{clearInterval(handle);document.removeEventListener('visibilitychange',visible);window.removeEventListener('focus',visible)}
  },[])
  useEffect(()=>{
    if(!import.meta.env.PROD||!('serviceWorker' in navigator))return
    void navigator.serviceWorker.ready.then(()=>setCached(true))
    void navigator.serviceWorker.register(new URL('./sw.js',document.baseURI)).then(reg=>{
      setWorker(reg.waiting??undefined)
      reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',()=>{
        if(reg.waiting&&navigator.serviceWorker.controller)setWorker(reg.waiting)
      }))
    }).catch(()=>setMessage('离线应用资源暂未就绪，请联网后重新打开。'))
  },[])
  const go=(n:number)=>{setTab(n);setFocus(undefined);window.scrollTo(0,0)}
  if(!s)return <main><p role="status">{message||'正在打开一点点…'}</p></main>
  const day=dateKey(new Date(now))
  const currentWeek=shift(week(day),past*7)
  const tasks=all(s)
  const chains=s.chains.filter(c=>open(c)&&(enabled(s,c.template)||!!c.startedAt||isCritical(c)))
  const urgent=chains.filter(c=>priority(s,c)===0)
  const daily=chains.filter(c=>c.template.category==='daily'&&!urgent.includes(c))
  const next=recommend(s,chains.filter(c=>c.template.category!=='daily'&&!urgent.includes(c)&&(c.template.category!=='optional'||!!c.startedAt)))
  const waiting=chains.filter(c=>c.steps[activeIndex(c)]?.status==='waiting')
  const picked=chains.find(c=>c.id===s.plan.pick)
  const selected=chains.find(c=>c.id===focus)
  const stages=recoveryStages(s,room)
  const nextRecovery=stages.findIndex(stage=>!stage.done)
  const openTask=(t:TaskTemplate,scope?:string)=>void update(x=>{
    if(!enabled(x,t))throw new Error('请先在设置中启用这项家务')
    const today=dateKey()
    if(t.category==='daily'&&x.chains.some(c=>c.template.id===t.id&&c.cycle===today&&!open(c)))throw new Error('今天已处理这项家务')
    if(t.id==='D05'&&!x.pendingTrash)x.pendingTrash=true
    const c=begin(x,t,Date.now(),t.id==='F01'?t.room:scope)
    if(t.id==='F01'&&scope&&activeIndex(c)===0&&c.steps[0].status==='ready'&&c.target.includes(scope)&&!c.covered.includes(scope))c.batch=[scope]
    setFocus(c.id);requestAnimationFrame(()=>document.getElementById('opened-chain')?.scrollIntoView({block:'start'}))
  })
  const stage=(c:ChainInstance,small=false)=><Stage key={c.id+'-'+activeIndex(c)} {...{s,c,update,now,small}}/>
  const section=(title:string,children:ReactNode)=><section className="section"><h2>{title}</h2>{children}</section>
  return <div className="app" data-theme={s.settings.theme}>
    <header><div className="brand">一点点</div><span>{new Date(now).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})}</span></header>
    <main data-tab={tabs[tab]}>
      {message&&<p className="notice" role="status">{message}</p>}
      {worker&&<div className="panel spread"><span>新版本已准备好</span><button onClick={()=>{navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});worker.postMessage('ACTIVATE')}}>更新应用</button></div>}
      {tab===0&&<>
        <h1>今天</h1>
        <div className="actions budget">
          <select aria-label="可投入时间" value={s.settings.budget} onChange={e=>{
            const minutes=e.target.value==='custom'?Number(prompt('本次可投入多少分钟？',String(s.settings.budget||15))):Number(e.target.value)
            if(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440)void update(x=>{x.settings.budget=minutes})
          }}><option value={0}>时间不限</option>{[...new Set([5,15,30,60,s.settings.budget].filter(Boolean))].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n} 分钟</option>)}<option value="custom">自定义</option></select>
          <select aria-label="当前精力" value={s.settings.energy} onChange={e=>void update(x=>{x.settings.energy=Number(e.target.value)})}>{['低精力','精力一般','精力充足'].map((v,i)=><option key={v} value={i}>{v}</option>)}</select>
        </div>
        {!!urgent.length&&section('先处理这一步',urgent.map(c=>stage(c,true)))}
        {!!waiting.length&&section('设备在运行',waiting.map(c=>stage(c,true)))}
        {section('每日必做',<>
          {daily.map(c=><details className="daily" key={c.id}><summary>{c.template.name}<small>{c.steps.filter(x=>x.status==='completed').length}/{c.steps.length} 步</small></summary>{stage(c,true)}</details>)}
          {s.chains.filter(c=>c.template.category==='daily'&&c.cycle===day&&(c.done!==undefined||c.skipped)).map(c=><div className="spread check done" key={c.id}><span>✓ {c.template.name} · {c.skipped?'无需处理':'已完成'}</span>
          {c.template.id!=='D05'&&<button onClick={()=>void update(x=>{
            const current=x.chains.find(item=>item.id===c.id)
            if(!current||open(current))return
            if(c.template.id==='D04'&&x.events.some(e=>e.template==='D05'&&e.at>=(current.done??Infinity)))throw new Error('垃圾已投放，无法撤销上游收集')
            if(c.template.id==='D01'&&x.events.some(e=>e.template==='P01'&&e.date===day))throw new Error('今天的换砂已覆盖铲砂')
            const started=current.done
            delete current.done;delete current.skipped
            if(c.template.id==='D04'&&started)x.pendingTrash=false
            current.steps=current.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))
            x.events=x.events.filter(e=>e.id!==c.id);x.samples=x.samples.filter(e=>!e.id.startsWith(c.id+':'))
          })}>撤销</button>}</div>)}
        </>)}
        {next&&(!s.plan.ended||next.template.category!=='optional')&&section('接下来',<><p className="muted">本步后这条家务预计还需 {Math.ceil(next.steps.slice(activeIndex(next)+1).reduce((sum,_,offset)=>sum+estimate(s,next,activeIndex(next)+1+offset).typical,0))} 分钟动手，可以以后接着做。</p>{stage(next)}</>)}
        {section('可选家务',s.plan.ended?<p>今天到这里。需要续接时仍会提示。</p>:<>
          {picked&&open(picked)&&stage(picked)}
          <div className="actions"><button onClick={()=>void update(x=>{
            if(picked&&open(picked))action(x,picked.id,activeIndex(picked),'skip',Date.now())
            drawOptional(x,Date.now());setDrawn(true)
          })}>{picked&&open(picked)?'换一个':'抽一件'}</button>
          <button onClick={()=>void update(x=>{x.plan.ended=true;delete x.plan.pick})}>今天就到这里</button></div>
          {!picked&&<p className="muted">{drawn?'当前没有适合抽取的家务。可以休息，或调整时间和精力。':'可以休息，或按当前时间和精力抽一件。'}</p>}
        </>)}
        {s.plan.ended&&<button onClick={()=>void update(x=>{x.plan.ended=false})}>继续看看</button>}
      </>}
      {tab===1&&<>
        <h1>家务</h1>
        {section('周目标',<div className="panel"><div className="spread"><button onClick={()=>setPast(past-1)}>前一周</button><span>{currentWeek.slice(5)} – {shift(currentWeek,6).slice(5)}</span><button disabled={past===0} onClick={()=>setPast(past+1)}>后一周</button></div>
          {tasks.filter(t=>t.id in weekly).map(t=><div className="spread target" key={t.id}><span>{t.name}</span><span>{weeklyCount(s,t.id,currentWeek)} / {frequency(s,t)}</span></div>)}
          {tasks.filter(t=>t.id in rolling).map(t=>{const last=[...s.events].reverse().find(e=>e.template===t.id);return <div className="spread target" key={t.id}><span>{t.name}</span><span>{last?'下次 '+shift(last.date,frequency(s,t)):'待首次完成'}</span></div>})}
        </div>)}
        {selected&&<div id="opened-chain">{stage(selected)}</div>}
        {section('本周待做',<div className="list">{chains.filter(c=>s.plan.allocation?.[c.id]).map(c=><details key={c.id}><summary>{c.template.name}<small>{s.plan.allocation?.[c.id].slice(5)}</small></summary>{stage(c)}</details>)}</div>)}
        {section('进行中',<div className="list">{chains.filter(c=>c.startedAt&&c.id!==focus).map(c=><details key={c.id}><summary>{c.template.name}</summary>{stage(c)}</details>)}{!chains.some(c=>c.startedAt)&&<p>暂无进行中的家务。</p>}</div>)}
        {section('家务库',<><input aria-label="搜索家务" placeholder="搜索名称、房间或编号" value={query} onChange={e=>setQuery(e.target.value)}/><Library items={tasks.filter(t=>enabled(s,t)&&[t.id,t.name,t.room].join(' ').toLowerCase().includes(query.toLowerCase()))} onStart={t=>openTask(t)}/></>)}
        {section('历史记录',<div className="list">{s.chains.filter(c=>c.done!==undefined||c.cancelled&&c.startedAt).slice().reverse().map(c=><details key={c.id}><summary>{c.template.name}<small>{localTime(c.done??c.created)}</small></summary>
          {c.batches?.map(batch=><p key={batch.rooms.join('、')}>已扫拖 {batch.rooms.join('、')} · 计时 {Math.round(batch.steps.reduce((sum,step)=>sum+step.ms,0)/60000)} 分钟</p>)}
          {c.steps.map((step,i)=>step.status==='completed'&&!c.template.steps[i].wait&&<div className="spread target" key={i}><span>{c.template.steps[i].label}{step.review&&' · 耗时待确认'}</span><button onClick={()=>{const value=prompt('实际动手分钟，填 0 忽略本次记录',String(Math.round(step.sample??0)));if(value!==null&&value.trim())void update(x=>timing(x,x.chains.find(item=>item.id===c.id)!,i,Number(value),Date.now()))}}>{step.sample?Math.round(step.sample*10)/10+' 分钟':'未计时'}</button></div>)}</details>)}
          {!!s.legacy.entries.length&&<details><summary>升级前的记录</summary>{[...s.legacy.entries].reverse().map(e=><p key={e.id}>{e.day} · {e.room.name} · {e.task.name} · {e.minutes} 分钟</p>)}</details>}
        </div>)}
      </>}
      {tab===2&&<>
        <h1>房间</h1>
        <div className="actions room-tabs">{Object.keys(rooms).map(r=><button className={room===r?'primary':''} key={r} onClick={()=>{setRoom(r);setFocus(undefined)}}>{r}</button>)}</div>
        <section className="panel"><h2>{room}</h2><p>{rooms[room as keyof typeof rooms]}</p><label>当前工作量 <select value={s.settings.rooms[room].workload} onChange={e=>void update(x=>{
          const n=Number(e.target.value);x.settings.rooms[room].workload=n
          x.chains.filter(c=>c.scope===room&&open(c)&&!c.startedAt).forEach(c=>{c.workload=n})
        })}>{workloads.map((v,i)=><option key={i} value={i}>{v}</option>)}</select></label></section>
        {selected&&<div id="opened-chain">{stage(selected)}</div>}
        {section('恢复顺序',<div className="panel">
          {s.settings.rooms[room].recovered?<p>常规维护</p>:<>
            {nextRecovery>=0?<><p>下一步 · {stages[nextRecovery].t.name}</p><button className="primary" onClick={()=>openTask(stages[nextRecovery].t,room)}>打开这一步</button></>:<p>当前恢复步骤已处理，可以确认进入常规维护。</p>}
            <details><summary>查看恢复顺序</summary><ol>{stages.map(({t,done},i)=><li key={t.id}>{t.name} · {done?'已处理':i===nextRecovery?'可以做':'稍后解锁'}</li>)}</ol></details>
          </>}
          <button onClick={()=>void update(x=>{const r=x.settings.rooms[room];r.recovered=!r.recovered;r.workload=r.recovered?1:2})}>{s.settings.rooms[room].recovered?'重新进入恢复':'确认基础已恢复'}</button>
        </div>)}
        {section('这个房间的家务',<Library items={tasks.filter(t=>enabled(s,t)&&t.room===room)} onStart={t=>openTask(t)}/>)}
      </>}
      {tab===3&&<Options {...{s,update,cached}}/>}
    </main>
    <nav aria-label="主导航">{tabs.map((t,i)=><button key={t} aria-current={tab===i?'page':undefined} onClick={()=>go(i)}><span aria-hidden="true">{['◷','☷','⌂','⚙'][i]}</span>{t}</button>)}</nav>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)

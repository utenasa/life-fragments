import {useEffect,useState,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {rooms,type TaskTemplate} from './catalog.ts'
import {
  action,activeIndex,all,begin,beginExtra,canStartLabor,chainDuration,drawOptional,durationInfo,enabled,frequency,
  deferLaundry,isCritical,laundryCheckDue,open,priority,recommend,recoveryStages,schedule,setRoomActive,shift,undoDaily,week,weekPreview,weeklyCount,
  type AppState,type ChainInstance,
} from './engine.ts'
import {dateKey} from './model.ts'
import {transact} from './db.ts'
import {Options} from './options.tsx'
import {Stage,formatMinutes,localTime} from './stage.tsx'
import {CustomTaskForm,HistoryList,TaskDetail,TaskList,singleAreaTaskIds,taskHistory} from './task-ui.tsx'
import {LaborBar,TimerBar} from './timer-ui.tsx'
import {startChoreLabor} from './execution.ts'
import {Navigation,Segmented,tabs} from './navigation.tsx'
import {CalendarPage} from './calendar.tsx'
import {laborDuration,todayLaborMs} from './labor-history.ts'
import {timerCanResume,type TimerTarget} from './timer.ts'
import './style.css'
import './ios.css'

export type Update = (fn:(s:AppState)=>void|AppState,clearLegacy?:boolean)=>Promise<void>
type Focus = {templateId:string;chainId?:string;scope?:string;execute?:boolean}
const taskViews=['家务库','进行中','周计划'] as const
const roomIcons:Record<string,string>={
  玄关:'M5 20V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v15M3 20h18M15 12h.01',
  客厅:'M4 11V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M2 11h20v6H2zM6 17v2M18 17v2',
  主卧:'M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M5 10V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4',
  卫生间:'M7 7a4 4 0 0 1 8 0v1H7V7Zm-2 5h14v2a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5v-2Zm4 7v2m6-2v2',
  阳台:'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2',
  厨房:'M4 7h16v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Zm4-4v4m8-4v4M8 13h8',
  杂物间:'M3 7h18v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Zm5-4h8l2 4H6l2-4Zm2 8h4',
}
function RoomIcon({room,size=18}:{room:string;size?:number}){
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={roomIcons[room]??roomIcons['杂物间']}/></svg>
}

function OptionalFilter({limit,onChange}:{limit:number;onChange:(limit:number)=>void}){
  return <details className="sub-card limit-filter"><summary>按时间筛选</summary>
    <label className="field">本次最多<select value={limit} onChange={e=>onChange(Number(e.currentTarget.value))}>
      <option value="0">不限</option>{[5,15,30,60].map(n=><option value={n} key={n}>{n} 分钟</option>)}
    </select></label>
  </details>
}
function App(){
  const [s,setState]=useState<AppState>()
  const [now,setNow]=useState(Date.now())
  const [tab,setTab]=useState(0)
  const [message,setMessage]=useState('')
  const [room,setRoom]=useState('客厅')
  const [roomOpen,setRoomOpen]=useState(false)
  const [taskView,setTaskView]=useState<(typeof taskViews)[number]>('家务库')
  const [focus,setFocus]=useState<Focus>()
  const [query,setQuery]=useState('')
  const [area,setArea]=useState('')
  const [weekOffset,setWeekOffset]=useState(0)
  const [limit,setLimit]=useState(0)
  const [drawn,setDrawn]=useState(false)
  const [roomDraw,setRoomDraw]=useState(false)
  const [creating,setCreating]=useState(false)
  const [cached,setCached]=useState(false)
  const [worker,setWorker]=useState<ServiceWorker>()
  const [updateRequested,setUpdateRequested]=useState(false)

  async function refresh(at=Date.now()){
    try{const state=await transact(x=>schedule(x,at));setNow(at);setState(state)}
    catch(error){setMessage(error instanceof Error?error.message:'本地数据无法读取')}
  }
  async function commit(fn:Parameters<Update>[0],clearLegacy=false){
    try{
      const at=Date.now()
      const x=await transact(state=>schedule(fn(schedule(state,at))||state,at),clearLegacy)
      setState(x);setNow(at);setMessage('')
      return true
    }catch(error){
      setMessage(error instanceof Error?error.message:'保存失败')
      return false
    }
  }
  const update:Update=async (fn,clearLegacy)=>{await commit(fn,clearLegacy)}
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
    }).catch(()=>setMessage('离线资源暂未就绪，请联网后重新打开。'))
  },[])
  const theme=s?.settings.theme
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-color-scheme: dark)')
    const sync=()=>{
      const dark=theme==='dark'||theme==='auto'&&preference.matches
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#131714':'#f3f5ef')
      document.body.style.backgroundColor=dark?'#131714':'#f3f5ef'
    }
    sync()
    preference.addEventListener('change',sync)
    return ()=>preference.removeEventListener('change',sync)
  },[theme])
  useEffect(()=>{
    if(focus)document.getElementById('opened-chain')?.scrollIntoView({block:'start'})
  },[focus])
  const go=(n:number)=>{setTab(n);setFocus(undefined);setRoomDraw(false);setRoomOpen(false);window.scrollTo(0,0)}
  if(!s)return <main><p role="status">{message||'正在打开一点点…'}</p></main>

  const day=dateKey(new Date(now))
  const selectedWeek=shift(week(day),weekOffset*7)
  const tasks=all(s)
  const chains=s.chains.filter(c=>open(c)&&(enabled(s,c.template)||!!c.startedAt||isCritical(c)||s.timer?.target.chainId===c.id||
    s.timerDrafts.some(timer=>timer.target.chainId===c.id)||s.labor?.chainId===c.id))
  const ongoing=(c:ChainInstance)=>!!c.startedAt||s.labor?.chainId===c.id||s.timer?.target.chainId===c.id||s.timerDrafts.some(timer=>timer.target.chainId===c.id)
  const urgent=chains.filter(c=>priority(s,c)===0&&c.steps[activeIndex(c)]?.status!=='waiting')
  const waiting=chains.filter(c=>!urgent.includes(c)&&['waiting','awaiting_confirmation'].includes(c.steps[activeIndex(c)]?.status))
  const daily=chains.filter(c=>(c.template.category==='daily'||c.template.id==='P12')&&!c.extra&&!urgent.includes(c)&&!waiting.includes(c))
  const cycleIds=new Set(['weekly','rolling'])
  const dueCycles=chains.filter(c=>!s.plan.ended&&!daily.includes(c)&&!urgent.includes(c)&&!waiting.includes(c)&&
    (cycleIds.has(c.template.category)||c.template.id==='L01')&&!!s.plan.allocation?.[c.id]&&s.plan.allocation[c.id]<=day)
  const next=recommend(s,dueCycles)
  const required=[...new Set([...daily,...dueCycles,...urgent,...waiting.filter(c=>c.template.category!=='optional')])]
  const requiredMinutes=required.reduce((total,c)=>total+chainDuration(s,c,true),0)
  const picked=chains.find(c=>c.id===s.plan.pick)
  const selectedTask=tasks.find(t=>t.id===focus?.templateId)??s.chains.find(c=>c.id===focus?.chainId)?.template
  const selectedChain=chains.find(c=>c.id===focus?.chainId)??(!focus?.chainId?chains.find(c=>
    c.template.id===selectedTask?.id&&(!focus?.scope||c.scope===focus.scope||c.template.id==='F01')):undefined)
  const roomStages=recoveryStages(s,room)
  const nextRecovery=roomStages.find(stage=>!stage.done)
  const roomState=s.settings.rooms[room]
  const related=(c:ChainInstance)=>c.scope===room||c.target.includes(room)||c.covered.includes(room)
  const roomDue=[...new Set([...urgent,...daily,...dueCycles])].filter(c=>related(c)&&!ongoing(c))
  const roomTasks=tasks.filter(t=>t.room===room||t.room==='全屋'&&singleAreaTaskIds.has(t.id)||roomStages.some(x=>x.t.id===t.id)||t.id==='F01'&&s.settings.robot.includes(room))
  const showTask=(t:TaskTemplate,scope?:string)=>{setRoomDraw(false);setFocus({templateId:t.id,scope})}
  function startTask(t:TaskTemplate,scope?:string,extra=false,nextTab?:number){
    let opened:ChainInstance|undefined
    void commit(x=>{
      if(!enabled(x,t)||scope&&x.settings.rooms[scope]?.active===false)throw new Error('请先启用这项家务所在的房间')
      const at=Date.now()
      if(extra)opened=beginExtra(x,t,at,scope??t.room)
      else {
        if(t.id==='D05')x.pendingTrash=true
        opened=begin(x,t,at,t.id==='F01'?t.room:scope??t.room)
      }
      if(t.id==='F01'&&scope&&activeIndex(opened)===0&&opened.steps[0].status==='ready'&&opened.target.includes(scope)&&!opened.covered.includes(scope)){
        opened.batch=[scope]
      }
      if(canStartLabor(x,opened)&&x.labor?.chainId!==opened.id)startChoreLabor(x,opened.id,at)
    }).then(saved=>{if(saved&&opened){if(nextTab!==undefined)setTab(nextTab);setFocus({templateId:t.id,scope,chainId:opened.id,execute:opened.template.steps.length>1})}})
  }
  function draw(current?:ChainInstance,scope?:string){
    let result:ChainInstance|undefined
    void commit(x=>{
      const at=Date.now()
      if(current&&open(current)){
        if(isCritical(current))throw new Error('请先完成需要及时续接的步骤')
        action(x,current.id,activeIndex(current),'skip',at)
      }
      result=drawOptional(x,at,Math.random,{room:scope,limit:scope?undefined:limit||undefined})
    }).then(saved=>{
      if(!saved)return
      if(scope){setRoomDraw(true);setFocus(result?{templateId:result.template.id,scope,chainId:result.id}:undefined)}
      else setDrawn(true)
    })
  }
  const stage=(c:ChainInstance,compact=false)=><Stage key={c.id+'-'+activeIndex(c)} {...{s,c,update,now,compact}}/>
  function openExecution(c:ChainInstance,start=false){
    const show=()=>{setTab(1);setFocus({templateId:c.template.id,chainId:c.id,scope:c.scope,execute:open(c)&&c.template.steps.length>1})}
    if(!start){show();return}
    void commit(state=>startChoreLabor(state,c.id)).then(ok=>{if(ok)show()})
  }
  function quick(c:ChainInstance){
    if(c.template.steps.length<=1)return stage(c,true)
    const index=activeIndex(c)
    const current=c.template.steps[index]
    const minutes=durationInfo(s!,c,index).minutes
    return <div className="panel compact-task spread" key={c.id}>
      <div><strong>{c.template.name}</strong><p>{current.label} · {current.wait?'设备等待':formatMinutes(minutes)}<br/>整链剩余 {formatMinutes(chainDuration(s!,c,true))}</p></div>
      <button className="btn-tinted" onClick={()=>openExecution(c,!ongoing(c)&&canStartLabor(s!,c))}>{ongoing(c)?'继续':'开始'}</button>
    </div>
  }
  const section=(title:string,children:ReactNode)=><section className="section"><h2>{title}</h2>{children}</section>
  const chainList=(items:ChainInstance[])=><div className="task-list">{items.map(c=><button className="task-row" key={c.id} onClick={()=>{
    if(tab===0)setTab(1)
    setFocus({templateId:c.template.id,chainId:c.id,scope:c.scope})
  }}><span>{c.template.name}{c.extra?' · 额外执行':''}</span><small>{c.template.steps[activeIndex(c)]?.label}</small></button>)}</div>

  const awaitingCount=waiting.filter(c=>c.steps[activeIndex(c)]?.status==='awaiting_confirmation').length
  const allocationRows=Object.entries(s.plan.allocation??{}).sort((a,b)=>a[1].localeCompare(b[1])).flatMap(([id,date])=>{
    const c=chains.find(item=>item.id===id)
    return c?[<li key={id}>{date.slice(5)} · {c.template.name} · {formatMinutes(chainDuration(s,c,true))}</li>]:[]
  })
  const previewRows=weekOffset>0?weekPreview(s,selectedWeek):[]
  function returnToTimer(target:TimerTarget){
    const chain=s!.chains.find(c=>c.id===target.chainId)
    if(!chain)return
    setTab(1)
    setFocus({templateId:chain.template.id,chainId:chain.id,scope:chain.scope,execute:open(chain)&&chain.template.steps.length>1})
  }
  const dailyDone=selectedTask?.category==='daily'&&s.events.some(e=>e.template===selectedTask.id&&e.date===day&&!e.extra)
  const extraUsed=!!selectedTask&&s.chains.some(c=>c.template.id===selectedTask.id&&c.cycle===day&&c.extra&&!c.cancelled)
  const dailyHandled=!!selectedTask&&selectedTask.category==='daily'&&s.chains.some(c=>
    c.template.id===selectedTask.id&&dateKey(new Date(c.skippedAt??c.created))===day&&c.skipped&&!c.extra)
  const handledToday=s.chains.filter(c=>c.template.category==='daily'&&!c.extra&&(c.done!==undefined||c.skipped)&&
    dateKey(new Date(c.done??c.skippedAt??c.created))===day)
  const afterRestore=async (fn:Parameters<Update>[0],clearLegacy=false)=>{
    if(await commit(fn,clearLegacy)){setFocus(undefined);setRoomDraw(false);setCreating(false)}
  }
  const history=taskHistory(s)
  return <div className="app" data-theme={s.settings.theme}>
    <header><div className="brand">一点点</div><span>{new Date(now).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})}</span></header>
    <LaborBar s={s} update={update} onReturn={id=>{const c=s.chains.find(chain=>chain.id===id);if(c)openExecution(c)}}/>
    {!s.labor&&<TimerBar timer={s.timer} drafts={s.timerDrafts} update={update} onReturn={returnToTimer} canResume={target=>timerCanResume(s,target)}/>}
    <main data-tab={tabs[tab]}>
      {message&&<p className="notice" role="status">{message}</p>}
      {worker&&<div className="panel spread"><span>新版本已准备好</span><button disabled={updateRequested} onClick={()=>{
        setUpdateRequested(true);navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});worker.postMessage('ACTIVATE')
      }}>更新应用</button></div>}

      {tab===0&&<>
        <h1>今天</h1>
        <section className="panel today-hero" aria-label="今日劳动概况">
          <div className="today-hero-main">
            <div><small className="today-kicker">今日已劳动</small><strong className="today-figure">{laborDuration(todayLaborMs(s,now))}</strong></div>
            <div className="today-hero-right">
              <strong>预计剩余 {formatMinutes(requiredMinutes)}</strong>
              <small>{handledToday.length?`已处理 ${handledToday.length} 项每日`:required.length?`还有 ${required.length} 项待处理`:'必要事项已清空'}</small>
            </div>
          </div>
          {(handledToday.length+required.length)>0&&<div className="progress-track" aria-hidden="true">
            <div className="progress-fill" style={{width:Math.round(100*handledToday.length/(handledToday.length+required.length))+'%'}}/>
          </div>}
        </section>
        {!!(urgent.length||waiting.length||s.legacy.reminders.length)&&section('需要续接',<>
          {urgent.map(c=>quick(c))}
          {!!waiting.length&&<details className="card-accordion wait-list"><summary>设备正在运行 · {waiting.length} 项{awaitingCount?`（${awaitingCount} 项待确认）`:''}</summary><div className="accordion-body">{waiting.map(c=>stage(c,true))}</div></details>}
          {s.legacy.reminders.map(item=><div className="panel spread" key={item.id}><p>旧版晾衣提醒 · {localTime(item.due)}</p><button className="btn-tinted" onClick={()=>void update(x=>{
            x.legacy.reminders=x.legacy.reminders.filter(r=>r.id!==item.id)
          })}>已处理</button></div>)}
        </>)}
        {section('每日基本家务',<>
          <div className="today-quick">{daily.map(c=>quick(c))}</div>
          {!!handledToday.length&&<details className="card-accordion today-completed"><summary>已处理 · {handledToday.length} 项</summary>
            <div className="accordion-body">{handledToday.map(c=><div className="spread done" key={c.id}>
              <span>{c.template.name} · {c.skipped?'无需处理':'已完成'}</span>
              {c.template.id!=='D05'&&<button className="quiet" onClick={()=>void update(x=>undoDaily(x,c.id,Date.now()))}>撤销</button>}
            </div>)}</div>
          </details>}
          {!daily.some(c=>c.template.id==='D05')&&!urgent.some(c=>c.template.id==='D05')&&s.settings.disabled.includes('D05')===false&&
            !handledToday.some(c=>c.template.id==='D05')&&<p className="stage-note">玄关有待带垃圾时会显示「带走垃圾」。</p>}
        </>)}
        {section('今日周期必做',<>
          {s.plan.ended?<div className="empty-card">已暂停今天的普通安排。</div>:next?quick(next):<div className="empty-card">目前没有可执行的周期事项。</div>}
          {!s.plan.ended&&laundryCheckDue(s,day)&&<div className="panel">
            <strong>检查脏衣量</strong>
            <div className="actions"><button className="primary" onClick={()=>{
              const laundry=tasks.find(t=>t.id==='L01')
              if(laundry)startTask(laundry,undefined,false,1)
            }}>衣物够了，开始洗衣</button><button className="quiet" onClick={()=>void update(x=>deferLaundry(x,Date.now()))}>两天后再看</button></div>
          </div>}
          {!!dueCycles.length&&<details className="card-accordion"><summary>查看今天的周期计划</summary><div className="accordion-body">{chainList(dueCycles)}</div></details>}
        </>)}
        {section('可选家务',<>
          {picked&&quick(picked)}
          <div className="panel optional-box">
            <div className="actions"><button className="btn-tinted" onClick={()=>draw(picked)}>{picked?'换一件':'抽一件'}</button>
              {s.plan.ended?<button className="btn-tinted" onClick={()=>void update(x=>{x.plan.ended=false})}>恢复今天的安排</button>:
                <button className="quiet" onClick={()=>void update(x=>{x.plan.ended=true;delete x.plan.pick;delete x.plan.pickAuto})}>今天不做了</button>}
            </div>
            <OptionalFilter limit={limit} onChange={setLimit}/>
            {drawn&&!picked&&<p className="stage-note">暂时没有合适的可选家务。</p>}
          </div>
        </>)}
      </>}

      {(tab===1||tab===2)&&selectedTask&&<div id="opened-chain">
        {focus?.execute&&selectedChain?<div className="execution">
          <button className="room-back" onClick={()=>setFocus({...focus,execute:false})}>返回家务详情</button>
          <h1>{selectedChain.template.name}</h1>
          <p className="muted">剩余主动劳动 {formatMinutes(chainDuration(s,selectedChain,true))}</p>
          <ol className="execution-progress">{selectedChain.template.steps.map((part,i)=>
            <li key={part.id} aria-current={i===activeIndex(selectedChain)?'step':undefined}>
              {selectedChain.steps[i].status==='completed'?'✓ ':''}{part.label}
            </li>)}</ol>
          {stage(selectedChain)}
        </div>:<TaskDetail key={selectedTask.id} s={s} t={selectedTask} chain={selectedChain} scope={focus?.scope} update={update}
          onBack={()=>{setFocus(undefined);setRoomDraw(false)}} onStart={()=>startTask(selectedTask,focus?.scope)}
          extraAvailable={!!dailyDone&&!extraUsed&&!selectedChain} startAllowed={!dailyHandled&&!dailyDone}
          onExtra={()=>startTask(selectedTask,focus?.scope,true)} stage={selectedChain?.template.steps.length===1?stage(selectedChain):undefined}
          onContinue={()=>selectedChain&&openExecution(selectedChain)} onScope={scope=>setFocus(previous=>previous&&({...previous,scope}))}/>}
        {tab===2&&roomDraw&&selectedChain&&<div className="actions"><button className="btn-tinted" onClick={()=>draw(selectedChain,room)}>换一个</button></div>}
      </div>}

      {tab===1&&!selectedTask&&<>
        <h1>家务</h1>
        <Segmented label="家务视图" choices={taskViews} value={taskView} onChange={setTaskView}/>
        {taskView==='周计划'&&section('周目标',<div className="panel">
          <div className="spread week-control">
            <button className="quiet week-prev" onClick={()=>setWeekOffset(n=>n-1)}>前一周</button>
            <span aria-live="polite">{selectedWeek.slice(5)} – {shift(selectedWeek,6).slice(5)}</span>
            <button className="quiet week-next" onClick={()=>setWeekOffset(n=>n+1)}>后一周</button>
          </div>
          {weekOffset!==0&&<button className="quiet" onClick={()=>setWeekOffset(0)}>回到本周</button>}
          {weekOffset>0&&<p className="stage-note">预计目标与参考安排</p>}
          {tasks.filter(t=>t.category==='weekly'&&(weekOffset<=0||enabled(s,t))).map(t=><div className="spread target" key={t.id}><span>{t.name}</span>
            <span>{weekOffset>0?`预计 ${frequency(s,t)} 次`:`${weeklyCount(s,t.id,selectedWeek)} / ${frequency(s,t)}`}</span></div>)}
          {weekOffset<=0&&tasks.filter(t=>t.category==='rolling').map(t=>{
            const last=s.events.findLast(e=>e.template===t.id&&(weekOffset===0||e.date<shift(selectedWeek,7)))
            return <div className="spread target" key={t.id}><span>{t.name}</span><span>{last?(weekOffset===0?'下次 '+shift(last.date,frequency(s,t)):'最近 '+last.date):'暂无完成记录'}</span></div>
          })}
          {weekOffset===0&&<details className="sub-card"><summary>本周安排</summary>
            {allocationRows.length?<ul>{allocationRows}</ul>:<p className="muted">本周暂无待安排的周期事项。</p>}
          </details>}
          {weekOffset>0&&<details className="sub-card" open><summary>参考安排</summary>{previewRows.length?<ul>{previewRows.map((entry,i)=>
            <li key={entry.template.id+'-'+i}>{entry.day.slice(5)} · {entry.template.name} · {formatMinutes(entry.minutes)}</li>)}</ul>:<p className="muted">暂无参考安排。</p>}</details>}
        </div>)}
        {taskView==='进行中'&&section('进行中',chains.some(ongoing)?chainList(chains.filter(ongoing)):<div className="empty-card">暂无进行中的家务。</div>)}
        {taskView==='家务库'&&<><section className="section">
          <div className="spread"><h2>家务库</h2><button className="btn-tinted" onClick={()=>setCreating(value=>!value)}>{creating?'关闭表单':'自定义家务'}</button></div>
          {creating&&<CustomTaskForm onCancel={()=>setCreating(false)} onCreate={async task=>{
            const saved=await commit(x=>{x.settings.custom.push(task)})
            if(saved){setCreating(false);showTask(task)}
            return saved
          }}/>}
          <div className="actions">
            <input aria-label="搜索家务" type="search" placeholder="搜索名称或编号" value={query} onChange={e=>setQuery(e.currentTarget.value)}/>
            <select aria-label="按区域筛选" value={area} onChange={e=>setArea(e.currentTarget.value)}><option value="">所有区域</option>
              {['全屋',...Object.keys(rooms)].map(r=><option key={r}>{r}</option>)}</select>
          </div>
          <TaskList items={tasks.filter(t=>(!area||t.room===area)&&[t.id,t.name,t.room].join(' ').toLowerCase().includes(query.toLowerCase().trim()))} onSelect={showTask}/>
        </section>
        {section('历史记录',<>
          {history.length?<HistoryList chains={history} timings={s.timerRecords} labor={s.laborRecords}/>:<div className="empty-card">暂无记录。</div>}
          {!!s.timerRecords.length&&<details className="card-accordion"><summary>计时记录</summary><div className="accordion-body">{[...s.timerRecords].reverse().map(entry=>
            <div className="spread target" key={entry.id}><span>{entry.target.title}<small> · {localTime(entry.recordedAt)}</small></span><span>{formatMinutes(entry.minutes)}</span></div>)}</div></details>}
          {!!s.legacy.entries.length&&<details className="card-accordion"><summary>升级前的记录</summary><div className="accordion-body">{[...s.legacy.entries].reverse().map(e=>
            <p key={e.id}>{e.day} · {e.room.name} · {e.task.name} · {formatMinutes(e.minutes)}</p>)}</div></details>}
        </>)}</>}
      </>}

      {tab===2&&!selectedTask&&<>
        <h1>房间</h1>
        {!roomOpen?<div className="room-grid">
          {Object.keys(rooms).map(r=>{
            const roomOn=s.settings.rooms[r].active
            const active=chains.filter(c=>(c.scope===r||c.target.includes(r))&&ongoing(c))
            const urgentCount=active.filter(c=>isCritical(c)).length
            const tone=!roomOn?'muted':urgentCount?'warn':active.length?'running':s.settings.rooms[r].recovered?'active':'neutral'
            const badge=!roomOn?'已暂停':urgentCount?`${urgentCount} 待续接`:active.length?`${active.length} 进行中`:s.settings.rooms[r].recovered?'常规维护':'待恢复'
            const hint=!roomOn?'点击可启用':urgentCount?'需要及时处理':active.length?'点击查看进度':s.settings.rooms[r].recovered?'状态良好':'查看恢复顺序'
            return <button className="room-tile" data-disabled={!roomOn||undefined} key={r} onClick={()=>{setRoom(r);setRoomOpen(true);setRoomDraw(false)}}>
              <span className="room-name">{r}</span>
              <span className="room-icon" data-tone={tone}><RoomIcon room={r}/></span>
              <small className="room-status" data-tone={tone}>{badge}</small>
              <span className="room-sub">{hint}</span>
            </button>
          })}
        </div>:<>
        <button className="room-back" onClick={()=>setRoomOpen(false)}>所有房间</button>
        <section className="panel room-hero">
          <div className="room-hero-head">
            <span className="room-icon large" data-tone={!roomState.active?'muted':roomState.recovered?'active':'neutral'}><RoomIcon room={room} size={22}/></span>
            <div className="room-hero-title">
              <h2>{room}</h2>
              <span className="room-status" data-tone={!roomState.active?'muted':roomState.recovered?'active':'neutral'}>
                {!roomState.active?'房间已停用':roomState.recovered?'常规维护':nextRecovery?'恢复中':'可进入常规维护'}
              </span>
            </div>
          </div>
          <div className="room-chips">{rooms[room as keyof typeof rooms].replace(/^[^：]+：/,'').split('、').map(item=>
            <span className="room-chip" key={item}>{item}</span>)}</div>
          <div className="actions"><button className="primary" disabled={!roomState.active} onClick={()=>draw(undefined,room)}>随机整理这间房</button></div>
          {roomDraw&&<p className="stage-note">这间房暂时没有合适的可选家务。</p>}
          <div className="room-toggle-row">
            <label className="check"><input type="checkbox" checked={roomState.active} onChange={event=>{
              const active=event.currentTarget.checked
              void update(x=>setRoomActive(x,room,active))
            }}/> 启用这个房间</label>
          </div>
        </section>
        {section('当前需要处理',roomDue.length?chainList(roomDue):<div className="empty-card">当前没有待处理事项。</div>)}
        {section('正在进行',chains.some(c=>related(c)&&ongoing(c))?chainList(chains.filter(c=>related(c)&&ongoing(c))):<div className="empty-card">暂无进行中的家务。</div>)}
        {section('恢复顺序',<div className="panel recovery-card">
          {roomState.recovered?<p className="stage-note">已确认基础恢复，目前按常规维护节奏安排。</p>:<>
            <div className="spread">
              <strong>恢复进度</strong>
              <small className="muted">{roomStages.filter(x=>x.done).length} / {roomStages.length} 步</small>
            </div>
            {roomStages.length>0&&<div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{width:Math.round(100*roomStages.filter(x=>x.done).length/roomStages.length)+'%'}}/>
            </div>}
            {nextRecovery?<div className="recovery-next spread">
              <div><small className="muted">下一步</small><div><strong>{nextRecovery.t.name}</strong></div></div>
              <button className="btn-tinted" disabled={!roomState.active} onClick={()=>showTask(nextRecovery.t,room)}>查看这一步</button>
            </div>:<p className="stage-note">恢复步骤已全部处理，可以进入常规维护。</p>}
            <details className="sub-card"><summary>查看恢复顺序</summary><ol>{roomStages.map(({t,done})=>
              <li key={t.id}>{t.name} · {done?'已处理':t.id===nextRecovery?.t.id?'可以做':'稍后解锁'}</li>)}</ol></details>
          </>}
          <div className="actions">
            <button className={roomState.recovered?'quiet':'btn-tinted'} disabled={!roomState.active} onClick={()=>void update(x=>{x.settings.rooms[room].recovered=!x.settings.rooms[room].recovered})}>
              {roomState.recovered?'重新进入恢复':'确认基础已恢复'}
            </button>
          </div>
        </div>)}
        {section('这个房间的家务',<TaskList items={roomTasks} onSelect={t=>showTask(t,room)}/>)}
        {section('最近完成',taskHistory(s,c=>related(c)&&!!c.done).length?<HistoryList chains={taskHistory(s,c=>related(c)&&!!c.done).slice(0,5)} timings={s.timerRecords} labor={s.laborRecords}/>:<div className="empty-card">暂无记录。</div>)}
        </>}
      </>}

      {tab===3&&<CalendarPage s={s} update={async fn=>{
        if(!await commit(fn))throw new Error('劳动记录保存失败')
      }} now={now}/>}
      {tab===4&&<Options s={s} update={afterRestore} cached={cached}/>}
    </main>
    <Navigation tab={tab} onSelect={go}/>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)

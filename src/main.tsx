import {useEffect,useState,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {rooms,rolling,weekly,type TaskTemplate} from './catalog.ts'
import {
  action,activeIndex,all,begin,beginExtra,chainDuration,chainTimerAllocations,drawOptional,enabled,frequency,
  isCritical,open,priority,recommend,recoveryStages,schedule,setRoomActive,shift,undoDaily,week,weekPreview,weeklyCount,
  type AppState,type ChainInstance,
} from './engine.ts'
import {dateKey} from './model.ts'
import {transact} from './db.ts'
import {Options} from './options.tsx'
import {Stage,formatMinutes,localTime} from './stage.tsx'
import {CustomTaskForm,HistoryList,TaskDetail,TaskList,taskHistory} from './task-ui.tsx'
import {StageTimer,TimerBar} from './timer-ui.tsx'
import {timerCanResume,type TimerTarget} from './timer.ts'
import './style.css'

export type Update = (fn:(s:AppState)=>void|AppState,clearLegacy?:boolean)=>Promise<void>
type Focus = {templateId:string;chainId?:string;scope?:string}
const tabs=['今天','家务','房间','设置']

function OptionalFilter({limit,onChange}:{limit:number;onChange:(limit:number)=>void}){
  return <details className="limit-filter"><summary>按时间筛选</summary>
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
  useEffect(()=>{
    if(focus)document.getElementById('opened-chain')?.scrollIntoView({block:'start'})
  },[focus])
  const go=(n:number)=>{setTab(n);setFocus(undefined);setRoomDraw(false);window.scrollTo(0,0)}
  if(!s)return <main><p role="status">{message||'正在打开一点点…'}</p></main>

  const day=dateKey(new Date(now))
  const selectedWeek=shift(week(day),weekOffset*7)
  const tasks=all(s)
  const chains=s.chains.filter(c=>open(c)&&(enabled(s,c.template)||!!c.startedAt||isCritical(c)||s.timer?.target.chainId===c.id||
    s.timerDrafts.some(timer=>timer.target.chainId===c.id)))
  const ongoing=(c:ChainInstance)=>!!c.startedAt||s.timer?.target.chainId===c.id||s.timerDrafts.some(timer=>timer.target.chainId===c.id)
  const waiting=chains.filter(c=>c.steps[activeIndex(c)]?.status==='waiting')
  const urgent=chains.filter(c=>!waiting.includes(c)&&priority(s,c)===0)
  const daily=chains.filter(c=>c.template.category==='daily'&&!c.extra&&!urgent.includes(c)&&!waiting.includes(c))
  const cycleIds=new Set(['weekly','rolling'])
  const dueCycles=chains.filter(c=>cycleIds.has(c.template.category)&&!urgent.includes(c)&&!waiting.includes(c)&&
    (!!s.plan.allocation?.[c.id]&&s.plan.allocation[c.id]<=day||ongoing(c)))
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
  const roomTasks=tasks.filter(t=>t.room===room||roomStages.some(x=>x.t.id===t.id)||t.id==='F01'&&s.settings.robot.includes(room))
  const showTask=(t:TaskTemplate,scope?:string)=>{setRoomDraw(false);setFocus({templateId:t.id,scope})}
  function startTask(t:TaskTemplate,scope?:string,extra=false){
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
      opened.startedAt??=at
    }).then(saved=>{if(saved&&opened)setFocus({templateId:t.id,scope,chainId:opened.id})})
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
  const wholeTimer=(c:ChainInstance)=>{
    if(c.template.steps.some(step=>step.wait)||!c.template.steps.length)return null
    const timerMatches=(timer:AppState['timer'])=>timer?.target.chainId===c.id&&timer.target.stepId==='chain'
    if(activeIndex(c)!==0&&!timerMatches(s.timer)&&!s.timerDrafts.some(timerMatches))return null
    return <StageTimer timer={s.timer} drafts={s.timerDrafts} update={update} canResume={target=>timerCanResume(s,target)} startLabel="整项计时" target={{
      chainId:c.id,stepId:'chain',durationKey:'chain:'+c.template.id,title:c.template.name,
      allocations:chainTimerAllocations(s,c),
    }}/>
  }
  const section=(title:string,children:ReactNode)=><section className="section"><h2>{title}</h2>{children}</section>
  const chainList=(items:ChainInstance[])=><div className="task-list">{items.map(c=><button className="task-row" key={c.id} onClick={()=>{
    setFocus({templateId:c.template.id,chainId:c.id,scope:c.scope})
  }}><span>{c.template.name}{c.extra?' · 额外执行':''}</span><small>{c.template.steps[activeIndex(c)]?.label}</small></button>)}</div>

  const oldReminders=s.legacy.reminders
  function returnToTimer(target:TimerTarget){
    const chain=s!.chains.find(c=>c.id===target.chainId)
    if(!chain)return
    setTab(1)
    setFocus({templateId:chain.template.id,chainId:chain.id,scope:chain.scope})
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
    <TimerBar timer={s.timer} drafts={s.timerDrafts} update={update} onReturn={returnToTimer} canResume={target=>timerCanResume(s,target)}/>
    <main data-tab={tabs[tab]}>
      {message&&<p className="notice" role="status">{message}</p>}
      {worker&&<div className="panel spread"><span>新版本已准备好</span><button disabled={updateRequested} onClick={()=>{
        setUpdateRequested(true);navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});worker.postMessage('ACTIVATE')
      }}>更新应用</button></div>}

      {tab===0&&<>
        <h1>今天</h1>
        {!!(urgent.length||waiting.length||oldReminders.length)&&section('需要续接',<>
          {urgent.map(c=>stage(c,true))}
          {waiting.map(c=>stage(c,true))}
          {oldReminders.map(item=><div className="panel spread" key={item.id}><p>旧版晾衣提醒 · {localTime(item.due)}</p><button onClick={()=>void update(x=>{
            x.legacy.reminders=x.legacy.reminders.filter(r=>r.id!==item.id)
          })}>已处理</button></div>)}
        </>)}
        <p className="today-estimate">今天剩余必做预计动手 <strong>{formatMinutes(requiredMinutes)}</strong></p>
        {section('每日必做',<>
          {daily.map(c=><details className="daily" key={c.id}><summary>{c.template.name}<small>{formatMinutes(chainDuration(s,c,true))}</small></summary>{wholeTimer(c)}{stage(c,true)}</details>)}
          {handledToday.map(c=>
            <div className="spread done" key={c.id}><span>✓ {c.template.name} · {c.skipped?'无需处理':'已完成'}</span>
              {c.template.id!=='D05'&&c.cycle===day&&<button onClick={()=>void update(x=>undoDaily(x,c.id,Date.now()))}>撤销</button>}
            </div>)}
          {!daily.some(c=>c.template.id==='D05')&&!urgent.some(c=>c.template.id==='D05')&&s.settings.disabled.includes('D05')===false&&
            !handledToday.some(c=>c.template.id==='D05')&&<p className="muted">玄关有待带垃圾时会显示「扔垃圾」。</p>}
        </>)}
        {section('今日周期必做',<>
          {next?stage(next,true):<p>目前没有可执行的周期步骤。</p>}
          <details><summary>查看今天的周期计划</summary>{dueCycles.length?<ul>{dueCycles.map(c=><li key={c.id}>{c.template.name} · 剩余 {formatMinutes(chainDuration(s,c,true))}</li>)}</ul>:<p>暂无其他安排。</p>}</details>
        </>)}
        {section('可选家务',s.plan.ended?<><p>今天的可选家务到这里。</p><button onClick={()=>void update(x=>{x.plan.ended=false})}>恢复推荐</button></>:<>
          {picked&&stage(picked)}
          <div className="actions"><button className="primary" onClick={()=>draw(picked)}>{picked?'换一个':'抽一件'}</button>
            <button onClick={()=>void update(x=>{x.plan.ended=true;delete x.plan.pick})}>今天不做了</button></div>
          <OptionalFilter limit={limit} onChange={setLimit}/>
          {drawn&&!picked&&<p>暂时没有合适的可选家务。</p>}
        </>)}
      </>}

      {(tab===1||tab===2)&&selectedTask&&<div id="opened-chain">
        <TaskDetail s={s} t={selectedTask} chain={selectedChain} scope={focus?.scope} update={update}
          onBack={()=>{setFocus(undefined);setRoomDraw(false)}} onStart={()=>startTask(selectedTask,focus?.scope)}
          extraAvailable={!!dailyDone&&!extraUsed&&!selectedChain} startAllowed={!dailyHandled&&!dailyDone}
          onExtra={()=>startTask(selectedTask,focus?.scope,true)} stage={selectedChain&&stage(selectedChain)}
          wholeTimer={selectedChain&&wholeTimer(selectedChain)}/>
        {tab===2&&roomDraw&&selectedChain&&<div className="actions"><button onClick={()=>draw(selectedChain,room)}>换一个</button></div>}
      </div>}

      {tab===1&&!selectedTask&&<>
        <h1>家务</h1>
        {section('周目标',<div className="panel">
          <div className="spread week-control">
            <button onClick={()=>setWeekOffset(n=>n-1)}>前一周</button>
            <span aria-live="polite">{selectedWeek.slice(5)} – {shift(selectedWeek,6).slice(5)}</span>
            <button onClick={()=>setWeekOffset(n=>n+1)}>后一周</button>
          </div>
          {weekOffset!==0&&<button className="quiet" onClick={()=>setWeekOffset(0)}>回到本周</button>}
          {weekOffset>0&&<p>预计目标与参考安排</p>}
          {tasks.filter(t=>t.id in weekly&&(weekOffset<=0||enabled(s,t))).map(t=><div className="spread target" key={t.id}><span>{t.name}</span>
            <span>{weekOffset>0?`预计 ${frequency(s,t)} 次`:`${weeklyCount(s,t.id,selectedWeek)} / ${frequency(s,t)}`}</span></div>)}
          {weekOffset<=0&&tasks.filter(t=>t.id in rolling).map(t=>{
            const last=s.events.findLast(e=>e.template===t.id&&(weekOffset===0||e.date<shift(selectedWeek,7)))
            return <div className="spread target" key={t.id}><span>{t.name}</span><span>{last?(weekOffset===0?'下次 '+shift(last.date,frequency(s,t)):'最近 '+last.date):'暂无完成记录'}</span></div>
          })}
          {weekOffset>0&&<details open><summary>参考安排</summary><ul>{weekPreview(s,selectedWeek).map((entry,i)=>
            <li key={entry.template.id+'-'+i}>{entry.day.slice(5)} · {entry.template.name} · {formatMinutes(entry.minutes)}</li>)}</ul></details>}
        </div>)}
        {section('进行中',chains.some(ongoing)?chainList(chains.filter(ongoing)):<p>暂无进行中的家务。</p>)}
        <section className="section">
          <div className="spread"><h2>家务库</h2><button onClick={()=>setCreating(value=>!value)}>{creating?'关闭表单':'自定义家务'}</button></div>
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
          {history.length?<HistoryList chains={history} timings={s.timerRecords}/>:<p>暂无记录。</p>}
          {!!s.timerRecords.length&&<details className="panel"><summary>计时记录</summary>{[...s.timerRecords].reverse().map(entry=>
            <div className="spread target" key={entry.id}><span>{entry.target.title}<small> · {localTime(entry.recordedAt)}</small></span><span>{formatMinutes(entry.minutes)}</span></div>)}</details>}
          {!!s.legacy.entries.length&&<details className="panel"><summary>升级前的记录</summary>{[...s.legacy.entries].reverse().map(e=>
            <p key={e.id}>{e.day} · {e.room.name} · {e.task.name} · {formatMinutes(e.minutes)}</p>)}</details>}
        </>)}
      </>}

      {tab===2&&!selectedTask&&<>
        <h1>房间</h1>
        <div className="actions room-tabs">{Object.keys(rooms).map(r=><button className={room===r?'primary':''} aria-pressed={room===r} key={r} onClick={()=>{
          setRoom(r);setFocus(undefined);setRoomDraw(false)
        }}>{r}</button>)}</div>
        <section className="panel">
          <h2>{room}</h2><p>{rooms[room as keyof typeof rooms]}</p>
          <p>{roomState.active?roomState.recovered?'常规维护':nextRecovery?'还有恢复步骤':'恢复步骤已处理':'房间已停用'}</p>
          <div className="actions"><button className="primary" disabled={!roomState.active||s.plan.ended} onClick={()=>draw(undefined,room)}>随机整理这间房</button></div>
          {roomDraw&&<p>这间房暂时没有合适的可选家务。</p>}
          <details><summary>房间配置</summary><label className="check"><input type="checkbox" checked={roomState.active} onChange={event=>{
            const active=event.currentTarget.checked
            void update(x=>setRoomActive(x,room,active))
          }}/> 启用这个房间</label></details>
        </section>
        {section('正在进行',chains.some(c=>related(c)&&ongoing(c))?chainList(chains.filter(c=>related(c)&&ongoing(c))):<p>暂无进行中的家务。</p>)}
        {section('恢复顺序',<div className="panel">
          {roomState.recovered?<p>常规维护</p>:<>
            {nextRecovery?<><p>下一步 · {nextRecovery.t.name}</p><button disabled={!roomState.active} onClick={()=>showTask(nextRecovery.t,room)}>查看这一步</button></>:<p>可以进入常规维护。</p>}
            <details><summary>查看恢复顺序</summary><ol>{roomStages.map(({t,done})=>
              <li key={t.id}>{t.name} · {done?'已处理':t.id===nextRecovery?.t.id?'可以做':'稍后解锁'}</li>)}</ol></details>
          </>}
          <button disabled={!roomState.active} onClick={()=>void update(x=>{x.settings.rooms[room].recovered=!x.settings.rooms[room].recovered})}>
            {roomState.recovered?'重新进入恢复':'确认基础已恢复'}
          </button>
        </div>)}
        {section('这个房间的家务',<TaskList items={roomTasks} onSelect={t=>showTask(t,room)}/>)}
        {section('最近完成',taskHistory(s,related).length?<HistoryList chains={taskHistory(s,related).slice(0,5)} timings={s.timerRecords}/>:<p>暂无记录。</p>)}
      </>}

      {tab===3&&<Options s={s} update={afterRestore} cached={cached}/>}
    </main>
    <nav aria-label="主导航">{tabs.map((t,i)=><button key={t} aria-current={tab===i?'page':undefined} onClick={()=>go(i)}><span aria-hidden="true">{['◷','☷','⌂','⚙'][i]}</span>{t}</button>)}</nav>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)

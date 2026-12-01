import {useEffect,useState} from 'react'
import {cancelTimer,elapsedMs,finishTimer,pauseTimer,recordTimer,resumeTimer,sameTimerTarget,startTimer,
  type ActiveTimer,type TimerState,type TimerTarget} from './timer.ts'
import './timer.css'

type TimerUpdate = (change:(s:TimerState)=>void)=>void|Promise<void>
type Controls = {
  timer?:ActiveTimer; drafts?:ActiveTimer[]; update:TimerUpdate
  canResume?:(target:TimerTarget)=>boolean
}

function useElapsed(timer:ActiveTimer) {
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(timer.status!=='running')return
    const ticker=setInterval(()=>setNow(Date.now()),500)
    return ()=>clearInterval(ticker)
  },[timer.id,timer.status])
  const seconds=Math.floor(elapsedMs(timer,now)/1000)
  const minutes=Math.floor(seconds/60)
  return minutes+':'+String(seconds%60).padStart(2,'0')
}
function Elapsed({timer}:{timer:ActiveTimer}) {
  const time=useElapsed(timer)
  return <output role="timer" aria-label="主动劳动时间" className="timer-elapsed">{time}</output>
}
function TimerActions({item,update,blocked=false,canResume=true}:{
  item:ActiveTimer;update:TimerUpdate;blocked?:boolean;canResume?:boolean
}){
  return <div className="timer-actions">
    {item.status==='running'&&<button type="button" onClick={()=>void update(s=>pauseTimer(s,item.id))}>暂停计时</button>}
    {item.status==='paused'&&canResume&&<button type="button" disabled={blocked} onClick={()=>void update(s=>resumeTimer(s,item.id))}>继续计时</button>}
    {item.status!=='review'&&<button type="button" onClick={()=>void update(s=>finishTimer(s,item.id))}>结束计时</button>}
    <button type="button" onClick={()=>void update(s=>cancelTimer(s,item.id))}>取消计时</button>
  </div>
}

function findReview(id:string){
  const review=document.getElementById('timer-review-'+id)
  for(let node=review?.parentElement;node;node=node.parentElement){
    if(node instanceof HTMLDetailsElement)node.open=true
  }
  review?.querySelector('input')?.focus()
}
export function StageTimer({timer,drafts=[],target,update,canResume,startLabel='开始计时'}:Controls&{
  target:TimerTarget;startLabel?:string
}) {
  const item=[timer,...drafts].find(candidate=>candidate&&sameTimerTarget(candidate.target,target))
  const otherRunning=timer?.status==='running'&&timer.id!==item?.id
  if(!item){
    return otherRunning?<div className="timer-stage">
      <button type="button" onClick={()=>void update(s=>{
        if(s.timer?.status==='running')pauseTimer(s,s.timer.id)
        startTimer(s,target)
      })}>暂停原计时并开始</button>
    </div>:<div className="timer-stage"><button type="button" onClick={()=>void update(s=>startTimer(s,target))}>{startLabel}</button></div>
  }
  return <div className="timer-stage">
    <Elapsed timer={item}/>
    {item.status==='review'?<button type="button" onClick={()=>findReview(item.id)}>确认实际耗时</button>
      :<TimerActions item={item} update={update} blocked={otherRunning} canResume={canResume?.(item.target)}/>}
  </div>
}
function TimerReview({timer,update}:{timer:ActiveTimer;update:TimerUpdate}){
  const defaultMinutes=String(Math.round(elapsedMs(timer)/600)/100)
  const [value,setValue]=useState(defaultMinutes)
  const minutes=value.trim()?Number(value):Number.NaN
  const valid=Number.isFinite(minutes)&&minutes>=0
  return <form id={'timer-review-'+timer.id} className="timer-review" onSubmit={e=>e.preventDefault()}>
    <label>实际耗时（分钟）<input type="number" min="0" step="any" inputMode="decimal" value={value} onChange={e=>setValue(e.currentTarget.value)}/></label>
    {timer.target.allocations&&<p>保存时会把这次总耗时分配给对应的主动步骤。</p>}
    <div className="timer-actions">
      <button type="button" disabled={!valid} onClick={()=>void update(s=>recordTimer(s,timer.id,minutes,true))}>保存为新的耗时基准</button>
      <button type="button" disabled={!valid} onClick={()=>void update(s=>recordTimer(s,timer.id,minutes,false))}>不更新耗时</button>
      <button type="button" onClick={()=>void update(s=>cancelTimer(s,timer.id))}>取消计时</button>
    </div>
  </form>
}
const statusLabel=(timer:ActiveTimer)=>timer.status==='running'?'计时中':timer.status==='paused'?'计时已暂停':'待确认耗时'
export function TimerBar({timer,drafts=[],update,onReturn,canResume}:Controls&{onReturn:(target:TimerTarget)=>void}) {
  if(!timer)return null
  return <aside aria-label="家务计时" className="active-timer-bar">
    <div className="timer-bar-line">
      <span className="timer-name" title={timer.target.title}>{timer.target.title}</span>
      <Elapsed timer={timer}/>
      <button type="button" onClick={()=>onReturn(timer.target)}>返回任务</button>
      <details open={timer.status==='review'||undefined} className="timer-menu">
        <summary>{statusLabel(timer)}</summary>
        <div className="timer-popover">
          {timer.status==='review'?<TimerReview key={timer.id} timer={timer} update={update}/>
            :<TimerActions item={timer} update={update} canResume={canResume?.(timer.target)}/>}
          {drafts.map(item=><details key={item.id}>
            <summary>{item.target.title} · {statusLabel(item)} <Elapsed timer={item}/></summary>
            <button type="button" onClick={()=>onReturn(item.target)}>返回任务</button>
            {item.status==='review'?<TimerReview timer={item} update={update}/>
              :<TimerActions item={item} update={update} blocked={timer.status==='running'} canResume={canResume?.(item.target)}/>}
          </details>)}
        </div>
      </details>
    </div>
  </aside>
}

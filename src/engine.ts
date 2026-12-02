import { baselines } from './catalog-data.ts'
import {catalog,robotRooms,weekly,rolling,stepDurationKey,type Machine,type TaskTemplate} from './catalog.ts'
import {dateKey,fresh as legacyFresh,type State as Legacy} from './model.ts'

import type {TimerAllocation,TimerState} from './timer.ts'
import {calibratedMinutes,type LaborState} from './labor.ts'
import {laborTotals} from './labor-history.ts'

export const defaultBudget=[13,15,15,15,25,30,27]
export const catCareId='D06'
export const recovery: Record<string,string[]> = {
  客厅:['L03','C02','C01','F01','C04'],主卧:['L03','B02','B01','F01','B06'],
  玄关:['E06','E01','F01','E04'],阳台:['D06','L03','F06','P11','P07'],
  卫生间:['W01','W03','W02','W07','W05'],厨房:['K02','F07','K01'],杂物间:['S01','S02','S03'],
}
export type Status = 'locked'|'ready'|'running'|'paused'|'waiting'|'awaiting_confirmation'|'completed'|'not_needed'|'cancelled'
export type StepInstance = {status:Status; startedAt?:number; expectedEndAt?:number; segmentAt?:number; ms:number; remaining:number; review?:boolean; sample?:number; completedAt?:number}
export type ChainInstance = {
  id:string; template:TaskTemplate; cycle:string; created:number; startedAt?:number; done?:number
  skipped?:boolean; skippedAt?:number; cancelled?:boolean; extra?:boolean; scope:string; covered:string[]; target:string[]; workload?:number
  steps:StepInstance[]; batches?:{rooms:string[];steps:StepInstance[]}[]; air?:boolean; batch:string[]; fallbackBed?:boolean; bedConfirmed?:boolean; credits?:string[]; preparedRooms?:string[]; materialConfirmed?:boolean; petTrashHandled?:boolean; towelsIncluded?:boolean; followup?:boolean
}
export type CompletionEvent = {id:string; date:string; at:number; template:string; scope:string; coverage:string[]; source:string; extra?:boolean}
export type TimingSample = {id:string; template:string; step:string; scope:string; workload:number; at:number; minutes:number}
export type RoomState = {active:boolean; recovered:boolean}
export type Settings = {
  baseline:number[]; minutes:Partial<Record<Machine,number>>; robot:string[]; disabled:string[]
  frequency:Record<string,number>; theme:string; rooms:Record<string,RoomState>; custom:TaskTemplate[]; overrides:Record<string,TaskTemplate>; budget:number[]
}
export type DailyPlan = {day:string; ended:boolean; pick?:string; pickAuto?:boolean; autoSuggested?:boolean; allocation?:Record<string,string>}
export type AppState = TimerState & LaborState & {version:4; laundryDeferredUntil?:string; legacyEstimates?:Record<string,number>; since:number; settings:Settings; chains:ChainInstance[]; events:CompletionEvent[]
 samples:TimingSample[]; pendingTrash:boolean; urgentTrash:boolean; urgent:string[]; cooldown:Record<string,number>; plan:DailyPlan; legacy:Legacy}
export function fresh(now=Date.now(),legacy=legacyFresh()):AppState {
  return {version:4,since:now,chains:[],events:[],samples:[],durations:{},durationLocks:{},laborRecords:[],timerDrafts:[],timerRecords:[],pendingTrash:false,urgentTrash:false,urgent:[],cooldown:{},plan:{day:dateKey(new Date(now)),ended:false},legacy,
    settings:{baseline:baselines.map(x=>x[1]),minutes:{},robot:[...robotRooms],disabled:[],frequency:{},theme:legacy.theme,custom:[],
      overrides:{},budget:[...defaultBudget],rooms:Object.fromEntries(Object.keys(recovery).map(r=>[r,{active:r!=='杂物间',recovered:false}]))}}
}
export function localDate(day:string) { return new Date(day+'T12:00:00') }
export function shift(day:string,days:number) {
  const date=localDate(day)
  date.setDate(date.getDate()+days)
  return dateKey(date)
}
export function week(day:string) { return shift(day,-((localDate(day).getDay()+6)%7)) }
export const open = (c:ChainInstance)=>c.done===undefined&&!c.skipped&&!c.cancelled
export const all = (s:AppState)=>[...catalog,...s.settings.custom].map(task=>s.settings.overrides?.[task.id]??task)
export function saveTask(s:AppState,t:TaskTemplate) {
  if(!t.name.trim()||!t.steps.length||!Number.isInteger(t.interval)||t.interval<0||t.category==='weekly'&&(t.interval<1||t.interval>7))
    throw new Error('请填写有效的家务名称、阶段和周期')
  if(t.id==='L01'&&(t.mode!=='conditional'||t.category!=='optional'))throw new Error('日常洗衣按衣量触发，可调整检查间隔')
  const seen=new Set<string>()
  for(const stage of t.steps){
    if(!stage.id||seen.has(stage.id)||!stage.label.trim()||!Number.isFinite(stage.minutes)||stage.minutes<0||stage.minutes>1440||
      stage.depends.some(id=>!seen.has(id)))
      throw new Error('阶段名称、耗时或前置顺序无效')
    seen.add(stage.id)
  }
  const original=catalog.find(task=>task.id===t.id)
  const protect=(step:TaskTemplate['steps'][number])=>!!(step.machine||step.wait||step.safety||step.guard||step.operation)
  if(original?.steps.some(protect)){
    const property=(step:TaskTemplate['steps'][number])=>JSON.stringify([step.id,step.depends,step.machine,!!step.wait,!!step.safety,step.guard,step.operation])
    if(original.steps.length!==t.steps.length||original.steps.some((step,index)=>property(step)!==property(t.steps[index])))
      throw new Error('设备等待、安全和共享流程的关键阶段必须保留')
  }
  if(!original&&!s.settings.custom.some(task=>task.id===t.id))throw new Error('找不到要变更的家务')
  const custom=s.settings.custom.findIndex(task=>task.id===t.id)
  if(custom>=0)s.settings.custom[custom]=structuredClone(t)
  else s.settings.overrides[t.id]=structuredClone(t)
  delete s.settings.frequency[t.id]
  for(const chain of s.chains.filter(c=>open(c)&&c.template.id===t.id&&!c.startedAt&&!hasTimerFor(s,c.id)))chain.cancelled=true
}
export function resetTask(s:AppState,id:string) {
  const original=catalog.find(t=>t.id===id)
  if(!original)return
  saveTask(s,original)
  delete s.settings.overrides[id]
  s.settings.disabled=s.settings.disabled.filter(key=>key!==id)
}
export const budgetForDay=(s:AppState,day:string)=>(s.settings.budget??defaultBudget)[(localDate(day).getDay()+6)%7]
export const frequency = (s:AppState,t:TaskTemplate)=>s.settings.frequency[t.id]??(t.version>=3?t.interval:weekly[t.id]??rolling[t.id]??t.interval)
export const enabled = (s:AppState,t:TaskTemplate)=>!s.settings.disabled.includes(t.id)&&
  (t.tier===1||t.category==='daily'||s.settings.rooms[t.room]?.active!==false)
export const activeIndex = (c:ChainInstance)=>c.steps.findIndex(step=>!['completed','not_needed'].includes(step.status))
export const weeklyCount = (s:AppState,id:string,start:string)=>s.events.filter(e=>e.template===id&&!e.extra&&e.date>=start&&e.date<shift(start,7)).length
function hasTimerFor(s:AppState,chainId:string) {
  return s.labor?.chainId===chainId||s.timer?.target.chainId===chainId||s.timerDrafts.some(timer=>timer.target.chainId===chainId)
}

export function refreshUnstartedRobot(s:AppState) {
  for(const c of s.chains){
    if(c.template.id==='F01'&&open(c)&&activeIndex(c)===0&&!c.startedAt&&!hasTimerFor(s,c.id))c.cancelled=true
  }
}

export function setRoomActive(s:AppState,room:string,active:boolean) {
  const state=s.settings.rooms[room]
  if(!state||state.active===active)return
  state.active=active
  if(s.settings.robot.includes(room))refreshUnstartedRobot(s)
}

export function recoveryStages(s:AppState,room:string){
  return (recovery[room]??[]).filter(id=>id!=='F01'||s.settings.robot.includes(room))
    .flatMap(id=>all(s).filter(t=>t.id===id&&enabled(s,t)))
    .map(t=>({t,done:t.id==='F01'?
      s.chains.some(c=>c.template.id==='F01'&&c.covered.includes(room)):
      s.chains.some(c=>(c.scope===room||c.target.includes(room)||c.template.id==='L03')&&c.template.id===t.id&&(c.done!==undefined||c.skipped))}))
}
export const roomWeight = (r:string)=>({客厅:1.5,主卧:1.5,阳台:1.5,卫生间:1.2,玄关:1,厨房:0.55,杂物间:0.45}[r]??1)
export function previewChain(s:AppState,t:TaskTemplate,scope=t.room):ChainInstance {
  const target=t.id==='F01'?s.settings.robot.filter(r=>robotRooms.includes(r)&&s.settings.rooms[r]?.active):[scope]
  return {id:'preview',template:t,cycle:s.plan.day,created:s.since,scope,covered:[],target,batch:[...target],
    steps:t.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))}
}

const regionalTasks=['F02','F03','M07','M08','M09','M10','M11']
function regionalScope(s:AppState,id:string){
  return Object.keys(s.settings.rooms).filter(r=>s.settings.rooms[r].active&&r!=='杂物间')
    .sort((a,b)=>(lastEvent(s,id,a)?.at??0)-(lastEvent(s,id,b)?.at??0))[0]
}
export function begin(s:AppState,t:TaskTemplate,now:number,scope=t.room) {
  if(regionalTasks.includes(t.id)&&scope==='全屋')scope=regionalScope(s,t.id)??scope
  const result=s.chains.find(c=>open(c)&&!c.extra&&c.template.id===t.id&&(['F01','L01','L02','L03'].includes(t.id)||t.category==='daily'||c.scope===scope))
  if(result)return result
  if(t.category==='daily'&&dailyCompleted(s,t.id,dateKey(new Date(now))))throw new Error('今天已经完成，可选择额外做一次')
  return createChain(s,t,now,scope)
}

export const dailyCompleted = (s:AppState,id:string,day:string)=>{
  const completed=(key:string)=>s.events.some(e=>e.template===key&&e.date===day&&!e.extra)
  return completed(id)||id===catCareId&&completed('D02')&&completed('D03')&&(completed('D01')||completed('P01'))
}

export function undoDaily(s:AppState,id:string,now:number) {
  const c=s.chains.find(item=>item.id===id)
  if(!c||c.template.category!=='daily'||open(c)||c.cancelled)return
  const day=dateKey(new Date(now))
  const doneEvent=s.events.find(e=>e.id===c.id)
  if((doneEvent?.date??skippedDate(c))!==day)throw new Error('只能撤销今天的家务记录')
  if(c.template.id==='D05')throw new Error('垃圾投放记录无法撤销')
  if(c.template.id==='D04'&&s.events.some(e=>e.template==='D05'&&e.at>=(c.done??Infinity)))throw new Error('垃圾已投放，无法撤销上游收集')
  if(!c.extra&&c.template.id==='D01'&&s.events.some(e=>e.template==='P01'&&e.date===day))throw new Error('今天的换砂已覆盖铲砂')
  if(c.template.id==='D04'&&c.done!==undefined)s.pendingTrash=false
  delete c.done
  delete c.skipped
  delete c.skippedAt
  delete c.startedAt
  c.steps=c.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))
  s.events=s.events.filter(e=>e.id!==c.id)
  s.samples=s.samples.filter(e=>!e.id.startsWith(c.id+':'))
}

export function beginExtra(s:AppState,t:TaskTemplate,now:number,scope=t.room) {
  const day=dateKey(new Date(now))
  if(t.category!=='daily'||!dailyCompleted(s,t.id,day))throw new Error('先完成今天的必做家务，再额外执行')
  const existing=s.chains.find(c=>c.extra&&c.template.id===t.id&&c.cycle===day&&!c.cancelled)
  if(existing){
    if(open(existing))return existing
    throw new Error('今天已额外执行过一次')
  }
  return createChain(s,t,now,scope,true)
}

function createChain(s:AppState,t:TaskTemplate,now:number,scope:string,extra=false) {
  const c=previewChain(s,t,scope)
  if(!c.target.length)throw new Error('请先选择机器人可达房间')
  const day=dateKey(new Date(now))
  c.id=crypto.randomUUID()
  c.template=structuredClone(t)
  c.cycle=t.category==='weekly'?week(day):day
  c.created=now
  if(extra)c.extra=true
  s.chains.push(c)
  reconcileCredits(s,c,day)
  return c
}

const equivalentLegacy:Record<string,string[]>={P13:['P03','P05','P06'],K02:['K02','K03'],E01:['E01','E02'],W05:['W05','W09'],W02:['W02','W11']}
function lastEvent(s:AppState,id:string,scope?:string){
  const relevant=(key:string)=>s.events.filter(e=>e.template===key&&!e.extra&&(scope===undefined||e.scope===scope))
  const own=relevant(id).at(-1)
  const equivalents=equivalentLegacy[id]
  if(!equivalents||own&&s.chains.some(c=>c.id===own.id&&c.template.version>=3))return own
  const sources=equivalents.map(key=>relevant(key).at(-1))
  if(sources.some(e=>!e))return own
  const confirmed=sources.filter((e):e is CompletionEvent=>!!e).sort((a,b)=>a.at-b.at)
  const earliest=confirmed[0], latest=confirmed.at(-1)!
  return latest.date<=shift(earliest.date,2)?latest:own
}
const skippedDate = (c:ChainInstance)=>dateKey(new Date(c.skippedAt??c.created))
function skippedFor(s:AppState,t:TaskTemplate,day:string,scope?:string) {
  return s.chains.some(c=>{
    if(!c.skipped||c.extra||c.template.id!==t.id||scope!==undefined&&c.scope!==scope)return false
    const skipped=skippedDate(c)
    if(t.category==='daily')return skipped===day
    if(t.category==='weekly')return week(skipped)===week(day)
    return skipped<=day&&day<shift(skipped,Math.max(1,frequency(s,t)))
  })
}

function addCredit(c:ChainInstance,key:string) {
  c.credits??=[]
  if(!c.credits.includes(key))c.credits.push(key)
}
function reconcileCredits(s:AppState,c:ChainInstance,day:string) {
  if(!open(c)||c.template.version<3)return
  const doneToday=(id:string,scope?:string)=>s.events.some(e=>e.template===id&&e.date===day&&!e.extra&&(!scope||e.coverage.includes(scope)))
  const useCredit=(key:string,condition:boolean)=>{
    if(condition)addCredit(c,key)
    else if(c.credits?.includes(key))c.credits=c.credits.filter(credit=>credit!==key)
  }
  const id=c.template.id
  if(id===catCareId&&(['P01','D01'].some(id=>doneToday(id))||s.chains.some(item=>item.template.id==='P01'&&
    item.template.steps.some((step,i)=>step.id==='restore'&&item.steps[i]?.status==='completed')&&item.cycle===day)))addCredit(c,'litter')
  if(id===catCareId&&!c.extra&&doneToday('D04'))addCredit(c,'pet-trash')
  if(id==='D04'&&s.chains.some(item=>item.template.id===catCareId&&item.petTrashHandled&&item.done!==undefined&&dateKey(new Date(item.done))===day))addCredit(c,'pet-trash')
  if(id==='C02'||id==='B02'){
    const step=id==='C02'?'sofa':'bed'
    if(c.scope===(step==='sofa'?'客厅':'主卧'))
      useCredit('clothes-'+step,s.chains.some(item=>item.template.id==='L03'&&item.cycle===day&&
        item.template.steps.some((def,i)=>def.id===step&&item.steps[i].status==='completed')))
  }
  if(id==='F03'&&c.template.steps[activeIndex(c)]?.id==='prepare')
    useCredit('dust',s.events.some(e=>(e.template==='F02'||e.template==='F01')&&e.coverage.includes(c.scope)&&e.date>=shift(day,-2)&&e.date<=day))
  if(id==='L03'&&(doneToday('L01')||s.chains.some(item=>item.template.id==='L01'&&open(item)&&activeIndex(item)>=0&&
    item.template.steps.slice(0,activeIndex(item)+1).some(step=>step.machine==='washer'&&step.wait))))
    addCredit(c,'dryer-batch')
  if(id==='L03'){
    const covered:Record<string,boolean>={dryer:!!c.credits?.includes('dryer-batch'),sofa:doneToday('C02','客厅'),bed:doneToday('B02','主卧')}
    for(const [index,step] of c.template.steps.entries()){
      if(!covered[step.id]||!['ready','locked'].includes(c.steps[index].status)||hasTimerFor(s,c.id))continue
      c.steps[index].status='not_needed'
      addCredit(c,step.id)
    }
    unlock(c)
  }
}
export function laundryCheckDue(s:AppState,day=s.plan.day) {
  const t=all(s).find(task=>task.id==='L01')
  if(!t||!enabled(s,t)||s.chains.some(c=>open(c)&&c.template.id==='L01')||s.laundryDeferredUntil&&day<s.laundryDeferredUntil)return false
  const start=s.chains.filter(c=>c.template.id==='L01').reduce((latest,c)=>{
    const wash=c.template.steps.findIndex((step,i)=>step.machine==='washer'&&!step.wait&&c.steps[i]?.status==='completed')
    return wash<0?latest:Math.max(latest,c.steps[wash].completedAt??c.steps[wash+1]?.startedAt??c.startedAt??c.created)
  },s.since)
  const checkDays=frequency(s,t)
  return day>=shift(dateKey(new Date(start)),checkDays>0?checkDays:3)
}
export function deferLaundry(s:AppState,now:number) {
  s.laundryDeferredUntil=shift(dateKey(new Date(now)),2)
}

export function reportUrgent(s:AppState,t:TaskTemplate,now:number) {
  if(!enabled(s,t))throw new Error('请先启用这项家务')
  if(s.urgent.includes(t.id)){
    s.urgent=s.urgent.filter(id=>id!==t.id)
    return
  }
  const day=dateKey(new Date(now))
  if(t.category==='daily'&&dailyCompleted(s,t.id,day))return beginExtra(s,t,now)
  if(skippedFor(s,t,day))throw new Error('本周期已标记无需处理')
  s.urgent.push(t.id)
}

export function schedule(s:AppState,now:number) {
  const day=dateKey(new Date(now))
  if(s.plan.day!==day)s.plan={day,ended:false}
  for(const c of s.chains) {
    if(!open(c))continue
    const wasDaily=c.extra||c.template.category==='daily'&&c.template.id!=='D05'
    if(wasDaily&&c.cycle!==day&&!hasTimerFor(s,c.id)){c.cancelled=true;continue}
    reconcileCredits(s,c,day)
    if(activeIndex(c)<0){finish(s,c,now,'相关家务抵扣');continue}
    const step=c.steps[activeIndex(c)]
    if(step?.status==='waiting'&&step.expectedEndAt!==undefined&&step.expectedEndAt<=now)step.status='awaiting_confirmation'
  }
  for(const t of all(s)) {
    if(!enabled(s,t)||t.id==='F01'&&!s.settings.robot.some(r=>s.settings.rooms[r]?.active))continue
    if(skippedFor(s,t,day))continue
    if(t.id==='D05') {
      if((s.pendingTrash||s.urgent.includes('D05'))&&!dailyCompleted(s,t.id,day))begin(s,t,now)
      continue
    }
    if(t.id===catCareId&&s.chains.some(c=>open(c)&&c.startedAt&&['D01','D02','D03'].includes(c.template.id)))continue
    if(t.category==='daily'&&!dailyCompleted(s,t.id,day)&&!s.chains.some(c=>c.template.id===t.id&&c.cycle===day&&!c.cancelled&&!c.extra)) {
      if(t.id==='D01'&&lastEvent(s,'P01')?.date===day)continue
      begin(s,t,now)
    }
    if(t.category==='weekly') {
      const count=weeklyCount(s,t.id,week(day)), goal=frequency(s,t)
      const offset=Math.floor(count*7/Math.max(1,goal))
      const last=lastEvent(s,t.id)
      if(count<goal&&day>=shift(week(day),offset)&&last?.date!==day)begin(s,t,now)
    }
    if(t.category==='rolling') {
      const last=lastEvent(s,t.id)
      if(!last||day>=shift(last.date,frequency(s,t))) {
        if(!s.chains.some(c=>open(c)&&c.template.id===t.id))begin(s,t,now)
      }
    }
    if(s.urgent.includes(t.id)&&!(t.category==='daily'&&dailyCompleted(s,t.id,day)))begin(s,t,now)
  }
  s.plan.allocation=allocate(s,day)
  if(s.plan.pick&&!s.chains.some(c=>c.id===s.plan.pick&&open(c)&&enabled(s,c.template)))delete s.plan.pick
  autoOptional(s,now)
  return s
}
const timingScope = (c:ChainInstance)=>c.template.id==='F01'?[...c.batch].sort().join('、'):c.scope
export function durationKey(c:ChainInstance,index:number) {
  const step=c.template.steps[index]
  if(c.template.id==='L01'&&c.air&&['4','9','transfer','putaway'].includes(step.id))return 'air-dry:'+step.id
  if(c.template.id==='F01'&&['1','prepare'].includes(step.id)&&c.batch.length>1)return 'floor-reset:robot-batch:'+c.batch.length
  return step.durationKey??stepDurationKey(c.template.id,step.id)
}

export function durationInfo(s:AppState,c:ChainInstance,index:number) {
  const step=c.template.steps[index]
  const key=durationKey(c,index)
  if(step.wait)return {minutes:0,source:'设备等待',durationKey:key} as const
  const manual=Object.hasOwn(s.durations,key)?s.durations[key]:undefined
  const locked=s.durationLocks?.[key]&&manual!==undefined
  const measured=locked?manual:calibratedMinutes(s,key)??manual
  const typical=measured??step.minutes
  if(c.template.version>=3&&c.template.id===catCareId&&c.credits?.includes('litter'))
    return {minutes:Math.max(1,typical*0.7),source:'已抵扣铲砂',durationKey:key} as const
  if(c.template.id==='F03'&&step.id==='prepare'&&c.credits?.includes('dust'))return {minutes:0,source:'已抵扣除尘',durationKey:key} as const
  if(measured!==undefined)return {minutes:measured,source:locked?'手动锁定':'实测基准',durationKey:key} as const
  if(step.baseline===undefined)return {minutes:step.minutes,source:'默认估计',durationKey:key} as const
  const divisor=c.template.steps.filter(x=>x.baseline===step.baseline).length
  return {minutes:s.settings.baseline[step.baseline]/divisor,source:'个人基准',durationKey:key} as const
}

export function chainDuration(s:AppState,c:ChainInstance,remaining=false) {
  const includedMinutes=(instance:ChainInstance,onlyPending:boolean)=>instance.template.steps.reduce((minutes,_,i)=>{
    const status=instance.steps[i]?.status
    if(status==='not_needed'||onlyPending&&status==='completed')return minutes
    return minutes+durationInfo(s,instance,i).minutes
  },0)
  if(remaining&&!open(c))return 0
  let total=includedMinutes(c,remaining)
  if(c.template.id==='F01'){
    if(!remaining)for(const batch of c.batches??[])total+=includedMinutes({...c,steps:batch.steps,batch:batch.rooms},false)
    const pending=c.target.filter(room=>!c.covered.includes(room)&&!c.batch.includes(room))
    if(open(c)&&pending.length)total+=includedMinutes({...c,steps:[],batch:pending},false)
  }
  return Math.round(total*1e9)/1e9
}

export function chainTimerAllocations(s:AppState,c:ChainInstance):TimerAllocation[] {
  if(c.template.steps.some(step=>step.wait))return []
  return c.template.steps.flatMap((step,i)=>{
    if(['completed','not_needed'].includes(c.steps[i].status))return []
    const {durationKey,minutes}=durationInfo(s,c,i)
    return [{stepId:step.id,durationKey,minutes}]
  })
}

export function configureBed(c:ChainInstance,fallback:boolean){
  const i=activeIndex(c)
  const v3=c.template.version>=3
  if(c.template.id!=='L02'||i<0||(v3?c.template.steps[i].id!=='strip':i>2)||c.steps[i].status==='running')return
  const positions=v3?(fallback?['strip','dust','wash','washing','transfer','drying','dress','putaway']:['strip','dust','dress','wash','washing','transfer','drying','putaway']):
    fallback?['0','1','2','3','5','6','7','8','4','9','10']:['0','1','2','3','4','5','6','7','8','9','10']
  const ordered=positions.map(id=>c.template.steps.findIndex(step=>step.id===id))
  if(ordered.some(index=>index<0))throw new Error('床品安全流程配置不完整')
  c.template.steps=ordered.map((index,n)=>({...c.template.steps[index],depends:n?[positions[n-1]]:[]}))
  c.steps=ordered.map(index=>c.steps[index])
  c.fallbackBed=fallback
  c.bedConfirmed=false
}
export function setAirDry(c:ChainInstance,air:boolean) {
  const i=activeIndex(c)
  if(c.template.id!=='L01'||i<0||!['4','transfer'].includes(c.template.steps[i].id))return
  c.air=air
  const v3=c.template.version>=3
  const labels=v3?['晾挂湿衣','确认衣物已晾干','收取干衣、悬挂及归位']:['将湿衣物展开晾晒','确认晾干','收衣架、洗衣用品归位']
  const defaults=v3?['转移湿衣并启动烘干或晾干','等待并确认干燥','取出干衣、悬挂归位及收尾']:['转入烘干机并启动','等待/确认干燥','清理烘干机滤网、洗衣用品归位']
  const ids=v3?['transfer','drying','putaway']:['4','5','9']
  for(const [index,key] of ids.entries()){
    const stage=c.template.steps.find(step=>step.id===key)
    if(stage)stage.label=(air?labels:defaults)[index]
  }
}
function machine(c:ChainInstance,i:number) {
  const resource=c.template.steps[i].machine
  return c.air&&resource==='dryer'?'air':resource
}
export function occupied(s:AppState,resource:Machine,except:string) {
  return s.chains.some(c=>open(c)&&c.id!==except&&c.steps.some((step,i)=>{
    if(machine(c,i)!==resource)return false
    if(['running','waiting','awaiting_confirmation'].includes(step.status))return true
    const def=c.template.steps[i]
    if(step.status!=='completed'||!def.wait)return false
    if(resource==='washer')return c.steps[i+1]?.status!=='completed'
    if(resource==='dryer'){
      const remove=c.template.steps.findIndex((stage,j)=>j>i&&['putaway','6','9'].includes(stage.id))
      return c.steps[remove<0?i+1:remove]?.status!=='completed'
    }
    return false
  }))
}
export function prepareRobotRoom(s:AppState,id:string,room:string,now:number) {
  const c=s.chains.find(x=>x.id===id&&open(x)&&x.template.id==='F01')
  if(!c||!c.batch.includes(room))return
  const i=activeIndex(c)
  if(c.template.steps[i]?.id!=='prepare')return
  c.preparedRooms=[...new Set([...(c.preparedRooms??[]),room])]
  if(c.batch.every(r=>c.preparedRooms?.includes(r)))action(s,id,i,'complete',now)
}
export function skipPreparation(s:AppState,id:string,now:number) {
  const c=s.chains.find(chain=>chain.id===id)
  if(c)action(s,id,activeIndex(c),'condition',now)
}
function learn(s:AppState,c:ChainInstance,i:number,minutes:number,now:number) {
  const step=c.template.steps[i]
  const id=c.id+':'+(c.batches?.length??0)+':'+step.id
  s.samples=s.samples.filter(x=>x.id!==id)
  if(minutes>0)s.samples.push({id,template:c.template.id,step:step.id,scope:timingScope(c),workload:c.workload??1,at:now,minutes})
}
export function timing(s:AppState,c:ChainInstance,i:number,value:number,now:number) {
  if(c.steps[i]?.status!=='completed'||!Number.isFinite(value)||value<0||value>1440)throw new Error('请输入有效的实际分钟数')
  c.steps[i].sample=value
  c.steps[i].review=false
  learn(s,c,i,value,now)
}
function unlock(c:ChainInstance) {
  const i=activeIndex(c)
  if(i>=0&&c.steps[i].status==='locked'&&c.template.steps[i].depends.every(id=>{
    const dependency=c.template.steps.findIndex(step=>step.id===id)
    return ['completed','not_needed'].includes(c.steps[dependency]?.status)
  }))c.steps[i].status='ready'
}
function finish(s:AppState,c:ChainInstance,now:number,source:string) {
  if(!open(c))return
  const id=c.template.id
  if(id==='F01') {
    c.covered=[...new Set([...c.covered,...c.batch])]
    if(c.target.some(x=>!c.covered.includes(x))) {
      c.batches??=[]
      c.batches.push({rooms:[...c.batch],steps:c.steps})
      c.batch=c.target.filter(x=>!c.covered.includes(x))
      c.preparedRooms=[]
      c.steps=c.template.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))
      return
    }
  }
  c.done=now
  const date=dateKey(new Date(now))
  s.events.push({id:c.id,date,at:now,template:id,scope:c.scope,coverage:id==='F01'?c.covered:[c.scope],source,...(c.extra?{extra:true}:{})})
  s.urgent=s.urgent.filter(x=>x!==id)
  if(['C07','S01','P01','D04'].includes(id))s.pendingTrash=true
  if(id==='D05'){
    s.pendingTrash=false
    s.urgentTrash=false
    for(const packing of s.chains.filter(x=>open(x)&&x.template.id==='E06'&&['2','take'].includes(x.template.steps[activeIndex(x)]?.id)&&x.steps[activeIndex(x)].status==='ready')){
      packing.steps[activeIndex(packing)].status='completed'
      finish(s,packing,now,c.id)
    }
  }
  if(id==='L01'&&c.towelsIncluded&&!dailyCompleted(s,'L05',date)){
    const template=all(s).find(t=>t.id==='L05')
    const separate=s.chains.find(item=>item.template.id==='L05'&&open(item))
    if(template&&enabled(s,template)&&(!separate||!separate.startedAt&&!hasTimerFor(s,separate.id))){
      const towels=separate??begin(s,template,now)
      for(const step of towels.steps)step.status='completed'
      finish(s,towels,now,c.id)
    }
  }
  if(id==='W07'&&c.template.version>=3){
    const template=all(s).find(t=>t.id==='W01')
    if(template&&template.room===c.scope&&enabled(s,template)&&!dailyCompleted(s,'W01',date)){
      const hair=begin(s,template,now)
      if(hair.template.version>=3&&activeIndex(hair)===0&&s.labor?.chainId!==hair.id){
        hair.steps[0].status='completed'
        finish(s,hair,now,c.id)
      }
    }
  }
  if(id==='P01') {
    const daily=s.chains.find(x=>open(x)&&x.template.id==='D01'&&x.cycle===date&&!x.extra&&!x.steps.some(step=>step.status==='running'))
    if(daily){
      daily.steps.forEach(x=>x.status='completed')
      finish(s,daily,now,c.id)
    }
  }
}
export function action(s:AppState,id:string,i:number,verb:'start'|'pause'|'complete'|'none'|'cancel'|'skip'|'already'|'condition',now:number,delay?:number) {
  schedule(s,now)
  const c=s.chains.find(x=>x.id===id)
  if(!c||!open(c)||activeIndex(c)!==i)return s
  const step=c.steps[i], def=c.template.steps[i]
  const resource=machine(c,i)
  const critical=isCritical(c)||c.steps.some(x=>['waiting','awaiting_confirmation'].includes(x.status))
    ||step.status==='running'&&(resource!==undefined||c.template.id==='P01'&&['1','empty'].includes(def.id))
  if(verb==='none'||verb==='cancel'||verb==='skip'){
    if(critical)throw new Error('请先完成安全续接，再退出这条家务')
    if(verb==='none'&&(c.template.category==='daily'||c.template.tier===1)&&!['D04','D05'].includes(c.template.id))throw new Error('这项每日家务需要实际完成')
    if(verb==='none'&&c.template.id==='D04'&&i>0)throw new Error('已开始收集，请确认垃圾是否放到玄关')
    if(verb==='skip'&&c.template.category!=='optional')return s
    if(verb==='cancel'&&c.template.category==='daily')throw new Error('今日事项仍可稍后处理')
    if(verb==='cancel')c.cancelled=true
    if(verb==='none'){
      c.skipped=true
      c.skippedAt=now
      step.status='not_needed'
      s.urgent=s.urgent.filter(template=>template!==c.template.id)
      if(c.template.id==='D05'){s.pendingTrash=false;s.urgentTrash=false}
    }
    if(verb==='skip'){
      s.cooldown[c.template.id]=now+4*3600000
      s.urgent=s.urgent.filter(template=>template!==c.template.id)
      if(!c.startedAt&&!hasTimerFor(s,c.id))c.cancelled=true
    }
    if(s.plan.pick===id)delete s.plan.pick
    return s
  }
  if(verb==='condition'){
    const legacyCat=c.template.id==='D03'&&(i===1||i===2)
    if(!legacyCat&&!def.optional||!['ready','running','paused'].includes(step.status))return s
    step.status='not_needed'
    if(activeIndex(c)<0){
      if(c.steps.some(phase=>phase.status==='completed'))finish(s,c,now,'已有操作或条件抵扣')
      else {c.skipped=true;c.skippedAt=now}
    }else unlock(c)
    return schedule(s,now)
  }
  if(c.template.id==='L02'&&['2','strip'].includes(def.id)&&!c.bedConfirmed)throw new Error(c.fallbackBed?'请先确认能在就寝前洗烘铺回':'请先确认有干净备用床品')
  if(def.guard==='floor-material'&&!c.materialConfirmed)throw new Error('请先确认地面适合蒸汽清洁')
  if(resource&&!def.wait&&occupied(s,resource,id))throw new Error('设备正在使用，请先处理另一条家务链')
  if(verb==='pause'){
    if(step.status==='running'&&def.interruptible){
      step.ms+=Math.max(0,now-(step.segmentAt??now))
      step.status='paused'
      delete step.segmentAt
    }
    return s
  }
  if(!['ready','running','paused','waiting','awaiting_confirmation'].includes(step.status))return s
  if(verb==='start'){
    if(step.status!=='ready'&&step.status!=='paused'||def.wait)return s
    c.startedAt??=now
    step.startedAt??=now
    step.segmentAt=now
    step.status='running'
    return s
  }
  if(def.wait&&!['waiting','awaiting_confirmation'].includes(step.status))return s
  const next=c.template.steps[i+1]
  const expectsMachine=next?.wait&&!next.passive
  const duration=expectsMachine?(delay??s.settings.minutes[machine(c,i+1)!]):undefined
  if(expectsMachine&&(!duration||!Number.isFinite(duration)||duration>14400||duration<1))throw new Error('请填写这次设备预计运行分钟数')
  c.startedAt??=now
  if(step.status==='running')step.ms+=Math.max(0,now-(step.segmentAt??now))
  delete step.segmentAt
  step.status='completed'
  step.completedAt=now
  if(c.template.id==='D04'&&i===3||c.template.id==='E06'&&(def.id==='pack'||i===1))s.pendingTrash=true
  if(c.template.id==='F01'&&def.id==='prepare')c.preparedRooms=[...new Set([...(c.preparedRooms??[]),...c.batch])]
  if(c.template.id==='P01'&&def.id==='restore')for(const daily of s.chains)if(open(daily)&&daily.template.id===catCareId&&daily.cycle===dateKey(new Date(now)))addCredit(daily,'litter')
  if(c.template.version<3&&step.ms>0&&verb!=='already'){
    const elapsed=step.ms/60000
    step.sample=elapsed
    step.review=elapsed>1440||dateKey(new Date(step.startedAt??now))!==dateKey(new Date(now))
    if(!step.review)learn(s,c,i,elapsed,now)
  }
  if(c.template.id==='F01'&&def.operation==='floor-reset') {
    for(const matched of s.chains.filter(x=>open(x)&&x.template.id==='RESET'&&c.batch.includes(x.scope)&&activeIndex(x)===2)){
      matched.steps[2].status='completed'
      finish(s,matched,now,c.id)
    }
  }
  if(c.template.id==='RESET'&&i===2){
    const matching=s.chains.find(x=>open(x)&&x.template.id==='F01'&&x.batch.length===1&&x.batch[0]===c.scope&&['1','prepare'].includes(x.template.steps[activeIndex(x)]?.id))
    if(matching){matching.steps[activeIndex(matching)].status='not_needed';unlock(matching)}
  }
  if(next?.wait){
    c.steps[i+1]={status:'waiting',startedAt:now,...(duration?{expectedEndAt:now+duration*60000}:{}),ms:0,remaining:1}
  }else if(activeIndex(c)<0)finish(s,c,now,'手动确认')
  else unlock(c)
  return schedule(s,now)
}
export function isCritical(c:ChainInstance){
  const i=activeIndex(c)
  return i>=0&&!!(c.template.steps[i].safety
    ||c.template.id==='P01'&&['1','empty'].includes(c.template.steps[i].id)&&c.steps[i].status==='running'
    ||c.template.id==='L02'&&(!c.template.version||c.template.version<3?!!c.fallbackBed&&i>=3&&i<=9:
      c.steps.some((step,index)=>c.template.steps[index].id==='strip'&&step.status==='completed')&&
      !c.steps.some((step,index)=>c.template.steps[index].id==='dress'&&step.status==='completed'))
    ||c.template.steps[i].wait&&c.template.steps[i].machine==='washer'&&c.steps[i].status==='awaiting_confirmation')
}
export function priority(s:AppState,c:ChainInstance) {
  if(isCritical(c)||s.urgent.includes(c.template.id)||c.template.id==='D05'&&s.urgentTrash)return 0
  if(c.template.category==='daily'||c.template.tier===1)return 1
  if(c.template.category!=='optional'||c.template.id==='L01'&&c.startedAt)return 2
  return 3
}
export function canRecommend(s:AppState,c:ChainInstance){
  const i=activeIndex(c)
  if(i<0||!open(c))return false
  const step=c.template.steps[i], resource=machine(c,i)
  return ['ready','running','paused','awaiting_confirmation'].includes(c.steps[i].status)&&(!resource||step.wait||!occupied(s,resource,c.id))
}
export function canStartLabor(s:AppState,c:ChainInstance){
  const i=activeIndex(c)
  const def=c.template.steps[i]
  if(!def||def.wait||!canRecommend(s,c))return false
  if(c.template.id==='L02'&&['2','strip'].includes(def.id)&&!c.bedConfirmed)return false
  return def.guard!=='floor-material'||!!c.materialConfirmed
}
export function recommend(s:AppState,chains:ChainInstance[]) {
  return chains.filter(c=>canRecommend(s,c)).sort((a,b)=>priority(s,a)-priority(s,b)||
    Number(!!b.startedAt)-Number(!!a.startedAt)||(s.plan.allocation?.[a.id]??s.plan.day).localeCompare(s.plan.allocation?.[b.id]??s.plan.day)||a.created-b.created)[0]
}

export function drawOptional(s:AppState,now:number,random=Math.random,{room,limit}:{room?:string;limit?:number}={}) {
  if(room&&!s.settings.rooms[room]?.active)return
  if(!room){delete s.plan.pick;delete s.plan.pickAuto}
  const day=dateKey(new Date(now))
  const pool=all(s).filter(t=>t.category==='optional'&&t.mode!=='conditional'&&(!room||t.room===room||recovery[room]?.includes(t.id)||regionalTasks.includes(t.id))&&enabled(s,t)
    &&!s.urgent.includes(t.id)&&(s.cooldown[t.id]??0)<=now&&
      (t.id!=='L05'||!s.chains.some(c=>c.template.id==='L01'&&open(c)&&c.towelsIncluded)))
    .flatMap(t=>{
      const existing=s.chains.find(c=>open(c)&&c.template.id===t.id&&(!room||room===c.scope))
      const scope=existing?.scope??room??(regionalTasks.includes(t.id)?regionalScope(s,t.id):t.room)??t.room
      if(skippedFor(s,t,day,scope))return []
      const last=lastEvent(s,t.id,scope)
      const days=frequency(s,t)
      const elapsed=last?(now-last.at)/86400000:Math.max(30,days)
      if(!existing&&(!days&&t.id!=='S03'&&!room||last&&day<shift(last.date,Math.max(1,days))))return []
      const c=existing??previewChain(s,t,scope)
      const i=activeIndex(c)
      if(!canRecommend(s,c)||c.template.steps[i].wait||limit!==undefined&&durationInfo(s,c,i).minutes>limit)return []
      const route=recoveryStages(s,scope)
      const recovering=!!s.settings.rooms[scope]&&!s.settings.rooms[scope].recovered
      const next=route.find(stage=>!stage.done)?.t.id
      return [{t,scope,weight:roomWeight(scope)*(1+elapsed/Math.max(frequency(s,t),7))*(existing?.startedAt?2:1)*(recovering&&next===t.id?3:1)}]
    })
  let choice=random()*pool.reduce((total,x)=>total+x.weight,0)
  for(const candidate of pool){
    choice-=candidate.weight
    if(choice<0){
      const chain=begin(s,candidate.t,now,candidate.scope)
      if(!room)s.plan.pick=chain.id
      return chain
    }
  }
}

const actualMinutes=(s:AppState,day:string)=>laborTotals(s.laborRecords,day,shift(day,1)).total/60000

function baseLoad(s:AppState,day:string){
  const today=day===s.plan.day
  const templates=all(s).filter(task=>enabled(s,task)&&task.id!=='D05')
  if(today)return actualMinutes(s,day)+s.chains.filter(c=>open(c)&&!c.extra&&(priority(s,c)===0||priority(s,c)===1))
    .reduce((sum,c)=>sum+chainDuration(s,c,true),0)
  return templates.filter(t=>t.category==='daily').reduce((sum,t)=>sum+chainDuration(s,previewChain(s,t)),0)
}

function preferredDay(s:AppState,dates:string[],loads:number[],heavy:number[],minutes:number,earliest:string,ideal:number,used=new Set<number>()){
  const scores=dates.map((day,i)=>{
    if(day<earliest||used.has(i))return Infinity
    const left=budgetForDay(s,day)-loads[i]
    const downgrade=day===s.plan.day?Math.min(6,Math.max(0,actualMinutes(s,shift(day,-1))-budgetForDay(s,shift(day,-1)))):0
    const weekday=(localDate(day).getDay()+6)%7
    const overflow=Math.max(0,minutes+ downgrade-left)
    return overflow*1.8+Math.max(0,minutes-7)*(weekday===0?2:weekday<4?0.7:0)+
      (minutes>=10?heavy[i]*14:0)+Math.abs(i-ideal)*2+loads[i]*0.15+
      (used.has(i-1)||used.has(i+1)?6:0)
  })
  const best=Math.min(...scores)
  return best===Infinity?-1:scores.indexOf(best)
}

export function weekPreview(s:AppState,start:string) {
  const days=Array.from({length:7},(_,i)=>shift(start,i))
  const loads=days.map(day=>baseLoad(s,day))
  const heavy=days.map(()=>0)
  const preview:{day:string;template:TaskTemplate;minutes:number}[]=[]
  const tasks=all(s).filter(t=>enabled(s,t)&&(t.id!=='F01'||s.settings.robot.some(r=>robotRooms.includes(r)&&s.settings.rooms[r]?.active)))
  const candidates=tasks.map(template=>({template,minutes:chainDuration(s,previewChain(s,template))}))
  for(const [i,day] of days.entries()){
    for(const {template,minutes} of candidates.filter(c=>c.template.category==='daily'&&c.template.id!=='D05')){
      preview.push({day,template,minutes})
    }
    if(i===0&&s.pendingTrash){
      const trash=candidates.find(c=>c.template.id==='D05')
      if(trash&&day===s.plan.day)preview.push({day,...trash})
    }
  }
  for(const {template,minutes} of candidates.filter(c=>c.template.category==='rolling')){
    const id=template.id
    const last=lastEvent(s,id)?.date
    const skipped=s.chains.filter(c=>c.template.id===id&&c.skipped&&!c.extra).map(skippedDate).sort().at(-1)
    const latest=[last,skipped].filter((x):x is string=>x!==undefined).sort().at(-1)
    const interval=Math.max(1,frequency(s,template))
    const anchor=latest?shift(latest,interval):s.plan.day
    const used=new Set<number>()
    days.forEach((day,nominal)=>{
      const elapsed=Math.round((localDate(day).getTime()-localDate(anchor).getTime())/86400000)
      if(elapsed<0||elapsed%interval!==0)return
      const defer=template.tier===1?0:Math.min(3,interval-1)
      const allowed=days.map((_,i)=>i).filter(i=>i<nominal||i>nominal+defer)
      const suggested=preferredDay(s,days,loads,heavy,minutes,day,nominal,new Set([...used,...allowed]))
      if(suggested<0)return
      used.add(suggested)
      loads[suggested]+=minutes
      if(minutes>=10)heavy[suggested]++
      preview.push({day:days[suggested],template,minutes})
    })
  }
  for(const {template,minutes} of candidates.filter(c=>c.template.category==='weekly').sort((a,b)=>b.minutes-a.minutes)){
    const count=Math.max(0,Math.min(7,frequency(s,template)))
    const used=new Set<number>()
    for(let occurrence=0;occurrence<count;occurrence++){
      const ideal=minutes>=10?Math.min(6,4+occurrence):Math.floor(occurrence*7/count)
      const i=preferredDay(s,days,loads,heavy,minutes,start,ideal,used)
      if(i<0)break
      used.add(i)
      loads[i]+=minutes
      if(minutes>=10)heavy[i]++
      preview.push({day:days[i],template,minutes})
    }
  }
  return preview.sort((a,b)=>a.day.localeCompare(b.day)||a.template.id.localeCompare(b.template.id))
}

function allocate(s:AppState,day:string){
  const dates=Array.from({length:7},(_,i)=>shift(day,i))
  const loads=dates.map(date=>baseLoad(s,date))
  const heavy=dates.map(()=>0)
  const allocation:Record<string,string>={}
  const candidates=s.chains.filter(c=>open(c)&&priority(s,c)===2&&enabled(s,c.template))
    .map(c=>({c,minutes:chainDuration(s,c,true)}))
    .sort((a,b)=>b.minutes-a.minutes||a.c.created-b.c.created)
  for(const {c,minutes} of candidates){
    const last=lastEvent(s,c.template.id)?.date
    const earliest=last&&last>=day?shift(last,1):day
    const age=Math.max(0,Math.round((localDate(day).getTime()-c.created)/86400000))
    const weekday=(localDate(day).getDay()+6)%7
    const i=age>=6&&weekday!==0?0:preferredDay(s,dates,loads,heavy,minutes,earliest,age>=3?0:minutes>=10?Math.max(0,4-weekday):0)
    if(i<0)continue
    loads[i]+=minutes
    if(minutes>=10)heavy[i]++
    allocation[c.id]=dates[i]
  }
  return allocation
}

export function autoOptional(s:AppState,now:number) {
  const day=s.plan.day
  if(s.plan.ended||s.plan.pick||s.plan.autoSuggested||localDate(day).getDay()===1)return
  const due=s.chains.filter(c=>open(c)&&priority(s,c)===2&&s.plan.allocation?.[c.id]===day)
  const limit=budgetForDay(s,day)-baseLoad(s,day)-due.reduce((sum,c)=>sum+chainDuration(s,c,true),0)
  if(limit<3)return
  const hash=Array.from(day).reduce((seed,char)=>(Math.imul(seed,31)+char.charCodeAt(0))>>>0,17)
  const c=drawOptional(s,now,()=>hash/4294967296,{limit})
  if(c){s.plan.pickAuto=true;s.plan.autoSuggested=true}
  return c
}

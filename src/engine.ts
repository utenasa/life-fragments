import { baselines } from './catalog-data.ts'
import {catalog,reset,robotRooms,weekly,rolling,type Machine,type TaskTemplate} from './catalog.ts'
import {dateKey,fresh as legacyFresh,type State as Legacy} from './model.ts'

export const workloads = ['轻度','常规','积存','严重积存']
export const coefficients = [0.6,1,1.8,2.5]
export const resetRooms = ['客厅','主卧','玄关','阳台','卫生间']
export const recovery: Record<string,string[]> = {
  客厅:['C07','C02','C01','F01','C04'],主卧:['B02','L03','B01','F01','B06'],
  玄关:['E06','E02','E01','F01','E04'],阳台:['F05','L03','P11','F01','P07'],
  卫生间:['W01','W03','W02','W07','W05'],厨房:['K02','K03','K01'],杂物间:['S01','S02','S03'],
}
export type Status = 'locked'|'ready'|'running'|'paused'|'waiting'|'awaiting_confirmation'|'completed'|'not_needed'|'cancelled'
export type StepInstance = {status:Status; startedAt?:number; expectedEndAt?:number; segmentAt?:number; ms:number; remaining:number; review?:boolean; sample?:number}
export type ChainInstance = {
  id:string; template:TaskTemplate; cycle:string; created:number; startedAt?:number; done?:number
  skipped?:boolean; cancelled?:boolean; scope:string; covered:string[]; target:string[]; workload:number
  steps:StepInstance[]; batches?:{rooms:string[];steps:StepInstance[]}[]; air?:boolean; batch:string[]; fallbackBed?:boolean; bedConfirmed?:boolean
}
export type CompletionEvent = {id:string; date:string; at:number; template:string; scope:string; coverage:string[]; source:string}
export type TimingSample = {id:string; template:string; step:string; scope:string; workload:number; at:number; minutes:number}
export type RoomState = {workload:number; active:boolean; recovered:boolean}
export type Settings = {
  baseline:number[]; estimates:Record<string,number>; budget:number; energy:number; weeklyBudget:number; buffer:number
  factors:number[]; minutes:Partial<Record<Machine,number>>; robot:string[]; disabled:string[]
  frequency:Record<string,number>; theme:string; rooms:Record<string,RoomState>; custom:TaskTemplate[]
}
export type DailyPlan = {day:string; ended:boolean; pick?:string; allocation?:Record<string,string>}
export type AppState = {version:2; since:number; settings:Settings; chains:ChainInstance[]; events:CompletionEvent[]
 samples:TimingSample[]; pendingTrash:boolean; urgentTrash:boolean; urgent:string[]; cooldown:Record<string,number>; plan:DailyPlan; legacy:Legacy}
export function fresh(now=Date.now(),legacy=legacyFresh()):AppState {
  return {version:2,since:now,chains:[],events:[],samples:[],pendingTrash:false,urgentTrash:false,urgent:[],cooldown:{},plan:{day:dateKey(new Date(now)),ended:false},legacy,
    settings:{baseline:baselines.map(x=>x[1]),estimates:{},budget:0,energy:1,weeklyBudget:0,buffer:0.2,factors:[...coefficients],
      minutes:{},robot:[...robotRooms],disabled:[],frequency:{},theme:legacy.theme,custom:[],
      rooms:Object.fromEntries(Object.keys(recovery).map(r=>[r,{workload:2,active:true,recovered:false}]))}}
}
export function localDate(day:string) { return new Date(day+'T12:00:00') }
export function shift(day:string,days:number) {
  const date=localDate(day)
  date.setDate(date.getDate()+days)
  return dateKey(date)
}
export function week(day:string) { return shift(day,-((localDate(day).getDay()+6)%7)) }
export const open = (c:ChainInstance)=>c.done===undefined&&!c.skipped&&!c.cancelled
export const all = (s:AppState)=>[...catalog,reset,...s.settings.custom]
export const frequency = (s:AppState,t:TaskTemplate)=>s.settings.frequency[t.id]??weekly[t.id]??rolling[t.id]??t.interval
export const enabled = (s:AppState,t:TaskTemplate)=>!s.settings.disabled.includes(t.id)&&s.settings.rooms[t.room]?.active!==false
export const activeIndex = (c:ChainInstance)=>c.steps.findIndex(step=>!['completed','not_needed'].includes(step.status))
export const weeklyCount = (s:AppState,id:string,start:string)=>s.events.filter(e=>e.template===id&&e.date>=start&&e.date<shift(start,7)).length
export function recoveryStages(s:AppState,room:string){
  return (recovery[room]??[]).filter(id=>id!=='F01'||s.settings.robot.includes(room))
    .map(id=>all(s).find(t=>t.id===id)!)
    .filter(t=>enabled(s,t))
    .map(t=>({t,done:t.id==='F01'?
      s.chains.some(c=>c.template.id==='F01'&&c.covered.includes(room)):
      s.chains.some(c=>c.scope===room&&c.template.id===t.id&&(c.done!==undefined||c.skipped))}))
}
export const roomWeight = (r:string)=>r==='厨房'?0.35:r==='杂物间'?0.1:1
export function begin(s:AppState,t:TaskTemplate,now:number,scope=t.room) {
  const result=s.chains.find(c=>open(c)&&c.template.id===t.id&&(t.id==='F01'||c.scope===scope))
  if(result)return result
  const day=dateKey(new Date(now))
  const target=t.id==='F01'?s.settings.robot.filter(r=>s.settings.rooms[r]?.active):[scope]
  if(!target.length)throw new Error('请先选择机器人可达房间')
  const c:ChainInstance={id:crypto.randomUUID(),template:structuredClone(t),cycle:t.category==='weekly'?week(day):day,
    created:now,scope,covered:[],target,batch:[...target],workload:s.settings.rooms[scope]?.workload??(t.id==='F01'?2:1),
    steps:t.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))}
  s.chains.push(c)
  return c
}
const lastEvent = (s:AppState,id:string)=>s.events.findLast(e=>e.template===id)
export function schedule(s:AppState,now:number) {
  const day=dateKey(new Date(now))
  if(s.plan.day!==day)s.plan={day,ended:false}
  for(const c of s.chains) {
    if(!open(c))continue
    if(['D01','D02','D03','D04'].includes(c.template.id)&&c.cycle!==day){c.cancelled=true;continue}
    const step=c.steps[activeIndex(c)]
    if(step?.status==='waiting'&&step.expectedEndAt!==undefined&&step.expectedEndAt<=now)step.status='awaiting_confirmation'
  }
  for(const t of all(s)) {
    if(!enabled(s,t)||t.id==='F01'&&!s.settings.robot.some(r=>s.settings.rooms[r]?.active))continue
    if(t.id==='D05') {
      if((s.pendingTrash||s.urgent.includes('D05'))&&!s.chains.some(c=>c.template.id===t.id&&open(c)))begin(s,t,now)
      continue
    }
    if(t.category==='daily'&&!s.chains.some(c=>c.template.id===t.id&&c.cycle===day)) {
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
        const candidates=resetRooms.filter(r=>s.settings.rooms[r].active)
        const scope=t.id==='RESET'?candidates[(candidates.indexOf(last?.scope??'')+1)%candidates.length]:t.room
        if(scope&&!s.chains.some(c=>open(c)&&c.template.id===t.id))begin(s,t,now,scope)
      }
    }
    if(s.urgent.includes(t.id))begin(s,t,now)
  }
  s.plan.allocation=allocate(s,day)
  return s
}
const minutesOf = (values:number[],fraction:number)=>{
  const sorted=[...values].sort((a,b)=>a-b)
  const index=(sorted.length-1)*fraction
  const low=Math.floor(index)
  return sorted[low]+(sorted[Math.ceil(index)]-sorted[low])*(index-low)
}
const timingScope = (c:ChainInstance)=>c.template.id==='F01'?[...c.batch].sort().join('、'):c.scope
export function estimate(s:AppState,c:ChainInstance,index:number) {
  const step=c.template.steps[index]
  const work=step.scalable?c.workload:1
  const baseline=step.baseline
  const divisor=baseline===undefined?1:c.template.steps.filter(x=>x.baseline===baseline).length
  const minutes=s.settings.estimates[c.template.id+':'+step.id]??(baseline===undefined?step.minutes:s.settings.baseline[baseline]/divisor)
  const fraction=c.template.id==='F01'&&step.scalable?c.batch.length/c.target.length:1
  const initial=minutes*fraction*(step.scalable?s.settings.factors[c.workload]:1)
  const values=s.samples.filter(x=>x.template===c.template.id&&x.step===step.id&&x.scope===timingScope(c)&&x.workload===work)
    .sort((a,b)=>b.at-a.at).slice(0,10).map(x=>x.minutes)
  const weight=Math.min(values.length/5,1)
  const typical=(initial*(1-weight)+(values.length?minutesOf(values,0.5)*weight:0))*c.steps[index].remaining
  return {typical, conservative:Math.ceil(Math.max(typical*(1+s.settings.buffer),values.length?minutesOf(values,0.75)*c.steps[index].remaining:0))}
}
export function configureBed(c:ChainInstance,fallback:boolean){
  const i=activeIndex(c)
  if(c.template.id!=='L02'||i<0||i>2||c.steps[2].status==='running')return
  const positions=fallback?['0','1','2','3','5','6','7','8','4','9','10']:['0','1','2','3','4','5','6','7','8','9','10']
  const ordered=positions.map(id=>c.template.steps.findIndex(step=>step.id===id))
  c.template.steps=ordered.map((index,n)=>({...c.template.steps[index],depends:n?[positions[n-1]]:[]}))
  c.steps=ordered.map(index=>c.steps[index])
  c.fallbackBed=fallback
  c.bedConfirmed=false
}
function machine(c:ChainInstance,i:number) {
  const resource=c.template.steps[i].machine
  return c.air&&resource==='dryer'?'air':resource
}
export function occupied(s:AppState,resource:Machine,except:string) {
  return s.chains.some(c=>open(c)&&c.id!==except&&c.steps.some((step,i)=>machine(c,i)===resource&&
    (['running','waiting','awaiting_confirmation'].includes(step.status)||resource==='washer'&&c.template.steps[i].wait&&step.status==='completed'&&c.steps[i+1]?.status!=='completed'||
    !c.template.steps[i].wait&&step.status==='completed'&&c.template.steps[i+1]?.wait&&c.steps[i+1].status!=='completed')))
}
function learn(s:AppState,c:ChainInstance,i:number,minutes:number,now:number) {
  const step=c.template.steps[i]
  const id=c.id+':'+(c.batches?.length??0)+':'+step.id
  s.samples=s.samples.filter(x=>x.id!==id)
  if(minutes>0)s.samples.push({id,template:c.template.id,step:step.id,scope:timingScope(c),workload:step.scalable?c.workload:1,at:now,minutes})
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
      c.steps=c.template.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))
      return
    }
  }
  c.done=now
  const date=dateKey(new Date(now))
  s.events.push({id:c.id,date,at:now,template:id,scope:c.scope,coverage:id==='F01'?c.covered:[c.scope],source})
  s.urgent=s.urgent.filter(x=>x!==id)
  if(['C07','S01','P01'].includes(id))s.pendingTrash=true
  if(id==='D05'){
    s.pendingTrash=false
    s.urgentTrash=false
    for(const packing of s.chains.filter(x=>open(x)&&x.template.id==='E06'&&activeIndex(x)===2&&x.steps[2].status==='ready')){
      packing.steps[2].status='completed'
      finish(s,packing,now,c.id)
    }
  }
  if(id==='P01') {
    const daily=s.chains.find(x=>open(x)&&x.template.id==='D01'&&x.cycle===date&&!x.steps.some(step=>step.status==='running'))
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
  if(verb==='none'||verb==='cancel'||verb==='skip'){
    if(critical)throw new Error('请先完成安全续接，再退出这条家务')
    if(verb==='none'&&c.template.id==='D04'&&i>0)throw new Error('已开始收集，请确认垃圾是否放到玄关')
    if(verb==='none'&&c.template.category!=='optional'&&c.template.id!=='D04'&&c.template.id!=='D05')throw new Error('该阶段需要实际完成')
    if(verb==='skip'&&c.template.category!=='optional')return s
    if(verb==='cancel'&&c.template.category==='daily')throw new Error('今日事项仍可稍后处理')
    if(verb==='cancel')c.cancelled=true
    if(verb==='none'){
      c.skipped=true
      step.status='not_needed'
      s.cooldown[c.template.id]=now+86400000
      if(c.template.id==='D05'){s.pendingTrash=false;s.urgentTrash=false}
    }
    if(verb==='skip'){
      s.cooldown[c.template.id]=now+4*3600000
      if(!c.startedAt)c.cancelled=true
    }
    if(s.plan.pick===id)delete s.plan.pick
    return s
  }
  if(verb==='condition'){
    if(c.template.id!=='D03'||i!==1&&i!==2||step.status!=='ready')return s
    step.status='not_needed'
    if(activeIndex(c)<0)finish(s,c,now,'检查后确认无需补充')
    else unlock(c)
    return schedule(s,now)
  }
  if(c.template.id==='L02'&&def.id==='2'&&!c.bedConfirmed)throw new Error(c.fallbackBed?'请先确认能在就寝前洗烘铺回':'请先确认有干净备用床品')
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
  const duration=next?.wait?(delay??s.settings.minutes[machine(c,i+1)!]):undefined
  if(next?.wait&&(!duration||!Number.isFinite(duration)||duration>14400||duration<1))throw new Error('请填写这次设备预计运行分钟数')
  c.startedAt??=now
  if(step.status==='running')step.ms+=Math.max(0,now-(step.segmentAt??now))
  delete step.segmentAt
  step.status='completed'
  if(c.template.id==='D04'&&i===3||c.template.id==='E06'&&i===1)s.pendingTrash=true
  if(step.ms>0&&verb!=='already'){
    const elapsed=step.ms/60000
    step.sample=elapsed
    step.review=elapsed>Math.max(90,estimate(s,c,i).typical*4)||dateKey(new Date(step.startedAt??now))!==dateKey(new Date(now))
    if(!step.review)learn(s,c,i,elapsed,now)
  }
  if(c.template.id==='F01'&&def.operation==='floor-reset') {
    const matched=s.chains.find(x=>open(x)&&x.template.id==='RESET'&&c.batch.includes(x.scope)&&activeIndex(x)===2)
    if(matched){matched.steps[2].status='completed';finish(s,matched,now,c.id)}
  }
  if(c.template.id==='RESET'&&i===2){
    const matching=s.chains.find(x=>open(x)&&x.template.id==='F01'&&x.batch.length===1&&x.batch[0]===c.scope&&activeIndex(x)===1)
    if(matching){matching.steps[1].status='completed';unlock(matching)}
  }
  if(next?.wait){
    c.steps[i+1]={status:'waiting',startedAt:now,expectedEndAt:now+duration!*60000,ms:0,remaining:1}
  }else if(activeIndex(c)<0)finish(s,c,now,'手动确认')
  else unlock(c)
  return schedule(s,now)
}
export function isCritical(c:ChainInstance){
  const i=activeIndex(c)
  return i>=0&&(c.template.steps[i].safety
    ||c.template.id==='L02'&&!!c.fallbackBed&&i>=3&&i<=9
    ||c.template.steps[i].wait&&c.steps[i].status==='awaiting_confirmation')
}
export function priority(s:AppState,c:ChainInstance) {
  if(isCritical(c)||s.urgent.includes(c.template.id)||c.template.id==='D05'&&s.urgentTrash)return 0
  if(c.template.category==='daily')return 1
  if(c.template.category!=='optional')return 2
  if(c.startedAt)return 3
  if(recovery[c.scope]?.includes(c.template.id)&&!s.settings.rooms[c.scope]?.recovered)return 4
  return 5
}
export function canRecommend(s:AppState,c:ChainInstance){
  const i=activeIndex(c)
  if(i<0||!open(c))return false
  const step=c.template.steps[i], resource=machine(c,i)
  return c.steps[i].status!=='waiting'&&(!resource||step.wait||!occupied(s,resource,c.id))
}
export function recommend(s:AppState,chains:ChainInstance[]) {
  const fits=(c:ChainInstance)=>estimate(s,c,activeIndex(c)).conservative<=(s.settings.budget||Infinity)
    &&c.template.steps[activeIndex(c)].energy<=s.settings.energy
  return chains.filter(c=>canRecommend(s,c)).sort((a,b)=>priority(s,a)-priority(s,b)||Number(fits(b))-Number(fits(a))||
    Number(!!b.startedAt)-Number(!!a.startedAt)||(s.plan.allocation?.[a.id]??s.plan.day).localeCompare(s.plan.allocation?.[b.id]??s.plan.day)||a.created-b.created)[0]
}
export function drawOptional(s:AppState,now:number,random=Math.random) {
  if(s.plan.ended)return
  delete s.plan.pick
  const pool=all(s).filter(t=>t.category==='optional'&&enabled(s,t)&&(s.cooldown[t.id]??0)<=now)
    .flatMap(t=>{
      const existing=s.chains.find(c=>open(c)&&c.template.id===t.id)
      const last=lastEvent(s,t.id)
      const elapsed=last?(now-last.at)/86400000:30
      if(!existing&&(!frequency(s,t)&&t.id!=='S03'||elapsed<Math.max(1,frequency(s,t))))return []
      const scope=existing?.scope??t.room
      const c=existing??{id:'candidate',template:t,scope,workload:s.settings.rooms[scope]?.workload??1,
        steps:t.steps.map((_,i)=>({status:i?'locked':'ready',ms:0,remaining:1}))} as ChainInstance
      const i=activeIndex(c)
      if(!canRecommend(s,c)||estimate(s,c,i).conservative>(s.settings.budget||Infinity)||t.steps[i].energy>s.settings.energy)return []
      const route=recoveryStages(s,scope)
      const recovering=!!s.settings.rooms[scope]&&!s.settings.rooms[scope].recovered
      const next=route.find(stage=>!stage.done)?.t.id
      if(recovering&&route.some(stage=>stage.t.id===t.id)&&next!==t.id&&!existing?.startedAt)return []
      return [{t,scope,weight:roomWeight(scope)*Math.min(4,1+elapsed/Math.max(frequency(s,t),7))*(existing?.startedAt?2:1)*(recovering&&next===t.id?3:1)}]
    })
  let choice=random()*pool.reduce((total,x)=>total+x.weight,0)
  for(const candidate of pool){
    choice-=candidate.weight
    if(choice<0){s.plan.pick=begin(s,candidate.t,now,candidate.scope).id;return}
  }
}



function allocate(s:AppState,day:string){
  const days=Array.from({length:7},(_,i)=>shift(week(day),i)).filter(date=>date>=day)
  const loads=days.map(()=>0)
  const allocation:Record<string,string>={}
  const candidates=s.chains.filter(c=>open(c)&&c.template.category!=='optional'&&c.template.category!=='daily'&&enabled(s,c.template))
    .map(c=>({c,minutes:c.steps.reduce((total,step,i)=>total+(['completed','not_needed'].includes(step.status)?0:estimate(s,c,i).conservative),0)}))
    .sort((a,b)=>Number(!!b.c.startedAt)-Number(!!a.c.startedAt)||b.minutes-a.minutes)
  for(const {c,minutes} of candidates){
    const match=(id:string)=>s.events.findLast(e=>e.template===id)?.date
    const last=match(c.template.id)
    const laundry=['L01','L02'].includes(c.template.id)
    const earliest=last&&last>=week(day)?shift(last,1):day
    const cost=loads.map((load,i)=>load+i*8+(days[i]<earliest?1000:0)
      +(laundry&&candidates.some(item=>allocation[item.c.id]===days[i]&&['L01','L02'].includes(item.c.template.id))?45:0))
    const i=c.startedAt||isCritical(c)?0:cost.indexOf(Math.min(...cost))
    loads[i]+=minutes
    allocation[c.id]=days[i]
  }
  return allocation
}

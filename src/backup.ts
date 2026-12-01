import {fresh,type AppState} from './engine.ts'
import {parseBackup as parseLegacy} from './db.ts'

const object=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const text=(v:unknown)=>typeof v==='string'&&v.length>0
const number=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const boolean=(v:unknown)=>typeof v==='boolean'
const strings=(v:unknown)=>Array.isArray(v)&&v.every(text)
const dictionary=(v:unknown,check:(value:any)=>boolean)=>object(v)&&Object.values(v as object).every(check)
const day=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)
const optional=(v:unknown,fn:(value:any)=>boolean)=>v===undefined||fn(v)
const machines=['washer','dryer','air','robot']
const statuses=['locked','ready','running','paused','waiting','awaiting_confirmation','completed','not_needed','cancelled']
const unique=(v:unknown,fn:(value:any)=>boolean)=>Array.isArray(v)&&v.every(fn)&&new Set(v.map(x=>x.id)).size===v.length
const stepState=(x:any)=>object(x)&&statuses.includes(x.status)&&number(x.ms)&&number(x.remaining,0,1)&&
  [x.startedAt,x.expectedEndAt,x.segmentAt,x.sample].every(n=>optional(n,number))&&optional(x.review,boolean)
function template(t:any){
  return object(t)&&[t.id,t.name,t.frequency,t.room,t.instructions].every(text)&&number(t.version,1)&&number(t.interval)
    &&['daily','weekly','rolling','optional'].includes(t.category)&&Array.isArray(t.resources)&&t.resources.every((r:string)=>machines.includes(r))
    &&unique(t.steps,(x:any)=>object(x)&&text(x.id)&&text(x.label)&&strings(x.depends)&&number(x.minutes)
      &&[x.scalable,x.interruptible,x.safety].every(boolean)&&number(x.energy,0,2)&&number(x.decision,0,2)
      &&optional(x.baseline,(n)=>Number.isInteger(n)&&number(n,0,30))&&optional(x.wait,boolean)&&optional(x.operation,text)
      &&optional(x.machine,(m)=>machines.includes(m)))&&t.steps.length>0
    &&t.steps.every((step:any,i:number)=>step.depends.every((id:string)=>t.steps.slice(0,i).some((previous:any)=>previous.id===id)))
}
export function parseBackup(input:string,now=Date.now()):AppState {
  const value=JSON.parse(input)
  if(value?.version===1)return fresh(now,parseLegacy(input))
  const s=value?.settings
  const defaults=fresh(now).settings
  if(value?.version!==2||!number(value.since)||!object(s)||!Array.isArray(s.baseline)||s.baseline.length!==31||
    !s.baseline.every((n:unknown)=>number(n,0,1440))||!dictionary(s.estimates,number)||!number(s.budget,0,1440)||
    !number(s.energy,0,2)||!number(s.weeklyBudget,0,10080)||!number(s.buffer,0,2)||!Array.isArray(s.factors)||
    s.factors.length!==4||!s.factors.every((n:unknown)=>number(n,0.1,10))||!dictionary(s.minutes,n=>number(n,1,14400))||
    !strings(s.robot)||!strings(s.disabled)||!dictionary(s.frequency,n=>Number.isInteger(n)&&number(n,0,3650))||
    !['auto','light','dark'].includes(s.theme)||!dictionary(s.rooms,r=>object(r)&&Number.isInteger(r.workload)&&number(r.workload,0,3)&&boolean(r.active)&&boolean(r.recovered))||
    !Object.keys(defaults.rooms).every(r=>Object.hasOwn(s.rooms,r))||!unique(s.custom,template)||
    !unique(value.chains,c=>object(c)&&text(c.id)&&template(c.template)&&day(c.cycle)&&number(c.created)&&
      optional(c.startedAt,number)&&optional(c.done,number)&&optional(c.skipped,boolean)&&optional(c.cancelled,boolean)&&optional(c.air,boolean)&&
      optional(c.fallbackBed,boolean)&&optional(c.bedConfirmed,boolean)&&text(c.scope)&&strings(c.target)&&strings(c.batch)&&strings(c.covered)&&
      Number.isInteger(c.workload)&&number(c.workload,0,3)&&Array.isArray(c.steps)&&c.steps.length===c.template.steps.length&&
      c.steps.every(stepState)&&c.target.length>0&&c.batch.length>0&&[...c.covered,...c.batch].every((r:string)=>c.target.includes(r))&&
      optional(c.batches,v=>Array.isArray(v)&&v.every(b=>object(b)&&strings(b.rooms)&&Array.isArray(b.steps)&&
        b.steps.length===c.template.steps.length&&b.steps.every(stepState))))||
    !unique(value.events,e=>object(e)&&text(e.id)&&day(e.date)&&number(e.at)&&text(e.template)&&text(e.scope)&&strings(e.coverage)&&text(e.source))||
    !unique(value.samples,x=>object(x)&&[x.id,x.template,x.step,x.scope].every(text)&&number(x.workload,0,3)&&number(x.at)&&number(x.minutes,0,1440))||
    !boolean(value.pendingTrash)||!boolean(value.urgentTrash)||!strings(value.urgent)||!dictionary(value.cooldown,number)||
    !object(value.plan)||!day(value.plan.day)||!boolean(value.plan.ended)||!optional(value.plan.pick,text)||!optional(value.plan.allocation,v=>dictionary(v,day)))
    throw new Error('备份格式无效或版本不受支持')
  parseLegacy(JSON.stringify(value.legacy))
  return value
}

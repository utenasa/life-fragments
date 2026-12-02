import {catalog,customTemplate,robotRooms,type TaskTemplate} from './catalog.ts'
import {categories,features,areas} from './data.ts'
import {fresh,open,saveTask,type AppState} from './engine.ts'
import type {State as LegacyState} from './model.ts'
import {isActiveTimer,isTimerRecord,reconcileTimer} from './timer.ts'
import {isLaborRecord,isLaborSession,migrateActiveLabor,reconcileLabor} from './labor.ts'
import {cancelUnstartedQueues,mapOldTaskSettings,mergeLegacyLabor,migrateV2StageClock,preserveManualCalibration} from './migrate-labor.ts'

const invalid=()=>new Error('备份格式无效或版本不受支持')
const object=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const text=(v:unknown)=>typeof v==='string'&&v.length>0
const number=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const boolean=(v:unknown)=>typeof v==='boolean'
const list=(v:unknown,check:(value:any)=>boolean)=>Array.isArray(v)&&v.every(check)
const strings=(v:unknown)=>list(v,text)
const dictionary=(v:unknown,check:(value:any)=>boolean)=>object(v)&&Object.values(v as object).every(check)
const durationKey=(v:unknown)=>typeof v==='string'&&text(v)&&!['__proto__','constructor','prototype'].includes(v)
const day=(v:unknown)=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false
  const date=new Date(v+'T12:00:00Z')
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===v
}
const optional=(v:unknown,check:(value:any)=>boolean)=>v===undefined||check(v)
const machines=['washer','dryer','air','robot']
const statuses=['locked','ready','running','paused','waiting','awaiting_confirmation','completed','not_needed','cancelled']
const unique=(v:unknown,check:(value:any)=>boolean)=>Array.isArray(v)&&v.every(check)&&new Set(v.map(x=>x.id)).size===v.length

function legacy(value:any):LegacyState {
  const room=(r:any)=>object(r)&&text(r.id)&&text(r.name)&&[...areas,'全屋'].includes(r.type)
  const task=(t:any)=>object(t)&&[t.id,t.family,t.name,t.area,t.standard].every(text)&&categories.includes(t.type)
    &&[0,1,2].includes(t.level)&&number(t.minutes,1)&&number(t.cycle,1)&&number(t.cooldown)
    &&list(t.needs,x=>features.includes(x))&&boolean(t.enabled)&&boolean(t.follow)
  const item=(e:any)=>object(e)&&room(e.room)&&task(e.task)
  if(!object(value)||value.version!==1||!unique(value.rooms,room)||!unique(value.tasks,task)
    ||!list(value.features,x=>features.includes(x))||!list(value.excluded,x=>categories.includes(x))
    ||!unique(value.entries,e=>item(e)&&text(e.id)&&number(e.at,0,8.64e15)&&day(e.day)&&number(e.minutes)&&boolean(e.partial)&&boolean(e.extra))
    ||!unique(value.reminders,r=>object(r)&&text(r.id)&&number(r.due,0,8.64e15))
    ||!strings(value.offers)||!list(value.draws,d=>object(d)&&day(d.day)&&text(d.area))
    ||![1,2,3].includes(value.count)||![0,1,2].includes(value.level)||!['auto','light','dark'].includes(value.theme)
    ||![value.motion,value.remind,value.onboard].every(boolean)||!object(value.today)||!day(value.today.day)
    ||(value.today.active!==null&&!item(value.today.active)))throw invalid()
  return value
}

const stepState=(x:any)=>object(x)&&statuses.includes(x.status)&&number(x.ms)&&optional(x.remaining,n=>number(n,0,1))
  &&[x.startedAt,x.expectedEndAt,x.segmentAt,x.sample,x.completedAt].every(n=>optional(n,number))&&optional(x.review,boolean)

function template(t:any){
  return object(t)&&[t.id,t.name,t.frequency,t.room,t.instructions].every(text)&&number(t.version,1)&&number(t.interval)
    &&['daily','weekly','rolling','optional'].includes(t.category)&&list(t.resources,r=>machines.includes(r))
    &&optional(t.mode,value=>value==='conditional')&&optional(t.tier,value=>[1,2,3].includes(value))
    &&unique(t.steps,(x:any)=>object(x)&&text(x.id)&&text(x.label)&&strings(x.depends)&&number(x.minutes)
      &&[x.interruptible,x.safety].every(boolean)&&optional(x.scalable,boolean)
      &&optional(x.energy,n=>number(n,0,2))&&optional(x.decision,n=>number(n,0,2))
      &&optional(x.baseline,n=>Number.isInteger(n)&&number(n,0,30))&&optional(x.wait,boolean)&&optional(x.operation,text)
      &&optional(x.machine,m=>machines.includes(m))&&optional(x.durationKey,durationKey)&&optional(x.hints,strings)
      &&optional(x.optional,boolean)&&optional(x.passive,boolean)&&optional(x.guard,guard=>guard==='floor-material'))
    &&t.steps.length>0
    &&t.steps.every((step:any,i:number)=>step.depends.every((id:string)=>t.steps.slice(0,i).some((previous:any)=>previous.id===id)))
}

function chain(c:any){
  return object(c)&&text(c.id)&&template(c.template)&&day(c.cycle)&&number(c.created)
    &&[c.startedAt,c.done,c.skippedAt].every(n=>optional(n,number))
    &&[c.skipped,c.cancelled,c.air,c.fallbackBed,c.bedConfirmed,c.extra,c.materialConfirmed,c.petTrashHandled,c.towelsIncluded,c.followup].every(v=>optional(v,boolean))
    &&optional(c.credits,strings)&&optional(c.preparedRooms,v=>strings(v)&&v.every((r:string)=>c.target.includes(r)))
    &&text(c.scope)&&strings(c.target)&&strings(c.batch)&&strings(c.covered)
    &&optional(c.workload,n=>Number.isInteger(n)&&number(n,0,3))&&list(c.steps,stepState)&&c.steps.length===c.template.steps.length
    &&c.target.length>0&&c.batch.length>0&&[...c.covered,...c.batch].every((r:string)=>c.target.includes(r))
    &&optional(c.batches,v=>list(v,b=>object(b)&&strings(b.rooms)&&list(b.steps,stepState)&&b.steps.length===c.template.steps.length))
}

function assertCommon(value:any,defaults:AppState){
  const s=value?.settings
  if(!number(value?.since)||!object(s)||!Array.isArray(s.baseline)||s.baseline.length!==31
    ||!s.baseline.every((n:unknown)=>number(n,0,1440))||!dictionary(s.minutes,n=>number(n,1,14400))
    ||!strings(s.robot)||!strings(s.disabled)||!dictionary(s.frequency,n=>Number.isInteger(n)&&number(n,0,3650))
    ||!['auto','light','dark'].includes(s.theme)||!dictionary(s.rooms,r=>object(r)&&boolean(r.active)&&boolean(r.recovered))
    ||!Object.keys(defaults.settings.rooms).every(r=>Object.hasOwn(s.rooms,r))||!unique(s.custom,template)
    ||!unique(value.chains,chain)
    ||!unique(value.events,e=>object(e)&&text(e.id)&&day(e.date)&&number(e.at)&&text(e.template)&&text(e.scope)
      &&strings(e.coverage)&&text(e.source)&&optional(e.extra,boolean))
    ||!unique(value.samples,x=>object(x)&&[x.id,x.template,x.step,x.scope].every(text)
      &&optional(x.workload,n=>number(n,0,3))&&number(x.at)&&number(x.minutes,0,1440))
    ||!boolean(value.pendingTrash)||!boolean(value.urgentTrash)||!strings(value.urgent)||!dictionary(value.cooldown,number)
    ||!object(value.plan)||!day(value.plan.day)||!boolean(value.plan.ended)||!optional(value.plan.pick,text)
    ||!optional(value.plan.pickAuto,boolean)||!optional(value.plan.autoSuggested,boolean)
    ||!optional(value.plan.allocation,v=>dictionary(v,day)))throw invalid()
  legacy(value.legacy)
}

function assertTiming(value:any){
  if(!dictionary(value.durations,n=>number(n))||!Object.keys(value.durations).every(durationKey)||!optional(value.timer,isActiveTimer)
    ||!unique(value.timerDrafts,x=>isActiveTimer(x)&&x.status!=='running')||!unique(value.timerRecords,isTimerRecord)
    ||value.timerDrafts.some((x:{id:string})=>x.id===value.timer?.id))throw invalid()
}

function assertV4(value:any){
  const s=value.settings
  if(!Array.isArray(s.budget)||s.budget.length!==7||!s.budget.every((n:unknown)=>number(n,0,1440))
    ||!dictionary(s.overrides,template)||!Object.entries(s.overrides).every(([id,value])=>durationKey(id)&&(value as TaskTemplate).id===id)
    ||!dictionary(value.durationLocks,boolean)||!Object.keys(value.durationLocks).every(durationKey)
    ||!optional(value.labor,isLaborSession)||!unique(value.laborRecords,isLaborRecord)
    ||!optional(value.laundryDeferredUntil,day)||!s.robot.every((room:string)=>robotRooms.includes(room))
    ||new Set(s.robot).size!==s.robot.length||value.laborRecords.some((record:{id:string})=>record.id===value.labor?.id)
    ||s.custom.some((task:TaskTemplate)=>catalog.some(builtin=>builtin.id===task.id)))throw invalid()
  const validationState={...value,chains:[],settings:{...s,frequency:{...s.frequency},custom:[...s.custom],overrides:{}}} as AppState
  try{
    for(const task of Object.values(s.overrides) as TaskTemplate[])saveTask(validationState,task)
  }catch{throw invalid()}
}

export function reconcileState(state:AppState,now=Date.now()):AppState {
  const picked=state.plan.pick
  if(picked&&!state.chains.some(c=>c.id===picked&&open(c)))delete state.plan.pick
  reconcileTimer(state,now)
  reconcileLabor(state,now)
  return state
}

export function restoreState(value:any,now=Date.now()):AppState {
  if(value?.version===1){
    const state=fresh(now,legacy(value))
    mergeLegacyLabor(state)
    return state
  }
  if(![2,3,4].includes(value?.version))throw invalid()
  const defaults=fresh(now)
  assertCommon(value,defaults)
  if(value.version>=3){
    assertTiming(value)
    if(!optional(value.legacyEstimates,v=>dictionary(v,number)))throw invalid()
    if(value.version===4){
      assertV4(value)
      return reconcileState(value,now)
    }
  }
  const s=value.settings
  if(value.version===2&&!dictionary(s.estimates,number))throw invalid()
  const reachable=[...new Set<string>(s.robot.filter((room:string)=>robotRooms.includes(room)))]
  const mapped=mapOldTaskSettings(s.disabled,s.frequency)
  const state:AppState={
    ...defaults,
    since:value.since,
    chains:value.chains,
    events:value.events,
    samples:value.samples,
    pendingTrash:value.pendingTrash,
    urgentTrash:value.urgentTrash,
    urgent:value.urgent,
    cooldown:value.cooldown,
    plan:value.plan,
    legacy:value.legacy,
    ...(value.version===2?{legacyEstimates:s.estimates}:{
      ...(value.legacyEstimates?{legacyEstimates:value.legacyEstimates}:{}),
      durations:{...value.durations},
      ...(value.timer?{timer:value.timer}:{}),
      timerDrafts:value.timerDrafts,
      timerRecords:value.timerRecords,
    }),
    settings:{
      ...defaults.settings,
      baseline:s.baseline,
      minutes:s.minutes,
      robot:reachable.length?reachable:[...robotRooms],
      ...mapped,
      theme:s.theme,
      rooms:Object.fromEntries(Object.entries(s.rooms).map(([name,room])=>{
        const {active,recovered}=room as {active:boolean;recovered:boolean}
        return [name,{active:name==='杂物间'?false:active,recovered}]
      })),
      custom:s.custom.map((task:TaskTemplate)=>{
        if(value.version!==2||!task.instructions.includes('。'))return task
        const definition=customTemplate(task.id,task.name,task.frequency,task.instructions)
        return {...task,steps:definition.steps}
      }),
    },
  }
  // Preserve original snapshots and older estimates for history. Only clearly
  // comparable explicitly saved measurements may calibrate newly grouped tasks.
  cancelUnstartedQueues(state)
  mergeLegacyLabor(state)
  preserveManualCalibration(state)
  migrateActiveLabor(state,now)
  if(value.version===2)migrateV2StageClock(state)
  return reconcileState(state,now)
}

export function parseBackup(input:string,now=Date.now()):AppState {
  let value:unknown
  try{value=JSON.parse(input)}catch{throw invalid()}
  return restoreState(value,now)
}

import {elapsedMs,type ActiveTimer,type TimerState} from './timer.ts'

export type LaborSpan = {start:number;end:number;stepId?:string}
export type LaborSample = {key:string;ms:number}
export type LaborRecord = {
  id:string;chainId?:string;templateId?:string;title:string;room:string;category:string
  startedAt:number;endedAt:number;spans:LaborSpan[];source:'timer'|'manual'|'legacy'
  stageIds:string[];completed:boolean;partialStepId?:string;adjustedMs?:number;excludeCalibration?:boolean;samples?:LaborSample[]
}
export type LaborSession = {
  id:string;chainId:string;templateId:string;title:string;room:string;category:string
  startedAt:number;activeSince?:number;stepId:string;spans:LaborSpan[];stageIds:string[]
  partial:boolean;samples:LaborSample[];adjustmentMs?:number;legacy?:boolean
}
export type LaborState = {labor?:LaborSession;laborRecords:LaborRecord[];durationLocks:Record<string,boolean>}
type LaborChain = {
  id:string;scope:string;startedAt?:number;done?:number;skipped?:boolean;cancelled?:boolean
  template:{id:string;name:string;room:string;category:string;steps:{id:string;wait?:boolean}[]}
  steps:{status:string}[]
}
type LaborContext = LaborState & Pick<TimerState,'timer'|'timerDrafts'> & {chains:LaborChain[]}
const maxDate=8640000000000000
const asObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const nonempty=(value:unknown):value is string=>typeof value==='string'&&value.length>0
const timestamp=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<maxDate
const goodKey=(key:unknown):key is string=>nonempty(key)&&!['__proto__','constructor','prototype'].includes(key)
const optional=<T>(value:unknown,guard:(value:unknown)=>value is T)=>value===undefined||guard(value)
const bool=(value:unknown):value is boolean=>typeof value==='boolean'
const labels=(value:unknown):value is string[]=>Array.isArray(value)&&value.every(nonempty)
const validSamples=(value:unknown):value is LaborSample[]=>Array.isArray(value)&&value.every(sample=>asObject(sample)&&goodKey(sample.key)&&timestamp(sample.ms)&&sample.ms>0)
export function isLaborSpan(value:unknown):value is LaborSpan {
  return asObject(value)&&timestamp(value.start)&&timestamp(value.end)&&value.end>=value.start&&optional(value.stepId,nonempty)
}
function orderedSpans(value:unknown,start:number,end?:number):value is LaborSpan[] {
  if(!Array.isArray(value))return false
  let last=start
  for(const span of value){
    if(!isLaborSpan(span)||span.start<last||end!==undefined&&span.end>end)return false
    last=span.end
  }
  return true
}
export function isLaborRecord(value:unknown):value is LaborRecord {
  return asObject(value)&&[value.id,value.title,value.room,value.category].every(nonempty)&&
    optional(value.chainId,nonempty)&&optional(value.templateId,nonempty)&&timestamp(value.startedAt)&&
    timestamp(value.endedAt)&&value.endedAt>=value.startedAt&&orderedSpans(value.spans,value.startedAt,value.endedAt)&&
    ['timer','legacy','manual'].includes(String(value.source))&&labels(value.stageIds)&&bool(value.completed)&&
    optional(value.partialStepId,nonempty)&&optional(value.adjustedMs,timestamp)&&optional(value.excludeCalibration,bool)&&optional(value.samples,validSamples)
}
export function isLaborSession(value:unknown):value is LaborSession {
  return asObject(value)&&[value.id,value.chainId,value.templateId,value.title,value.room,value.category,value.stepId].every(nonempty)&&
    timestamp(value.startedAt)&&optional(value.activeSince,timestamp)&&
    orderedSpans(value.spans,value.startedAt,typeof value.activeSince==='number'?value.activeSince:undefined)&&
    (value.activeSince===undefined||value.activeSince>=value.startedAt)&&labels(value.stageIds)&&bool(value.partial)&&
    validSamples(value.samples)&&optional(value.legacy,bool)&&
    (value.adjustmentMs===undefined||typeof value.adjustmentMs==='number'&&Number.isFinite(value.adjustmentMs)&&Math.abs(value.adjustmentMs)<maxDate)
}
function currentStep(chain:LaborChain) {
  if(chain.done!==undefined||chain.skipped||chain.cancelled)return undefined
  const index=chain.steps.findIndex(step=>!['completed','not_needed'].includes(step.status))
  if(index<0||!['ready','paused','running'].includes(chain.steps[index].status))return undefined
  const step=chain.template.steps[index]
  return step.wait?undefined:step
}
function sumSpans(spans:LaborSpan[]) {
  return spans.reduce((total,span)=>total+span.end-span.start,0)
}
function lastTime(session:LaborSession){
  return Math.max(session.startedAt,session.spans.at(-1)?.end??0,session.activeSince??0)
}
function safeNow(now:number,floor:number){
  return timestamp(now)?Math.max(now,floor):floor
}
function rawElapsed(session:LaborSession,now:number) {
  return sumSpans(session.spans)+(session.activeSince===undefined?0:Math.max(0,safeNow(now,session.activeSince)-session.activeSince))
}
export function laborElapsedMs(session:LaborSession,now=Date.now()) {
  return Math.max(0,rawElapsed(session,now)+(session.adjustmentMs??0))
}
function closeSpan(session:LaborSession,now:number) {
  if(session.activeSince===undefined)return
  const end=safeNow(now,lastTime(session))
  if(end>session.activeSince)session.spans.push({start:session.activeSince,end,stepId:session.stepId})
  delete session.activeSince
}
function sessionStepWasPartial(s:LaborState,chainId:string,stepId:string) {
  return s.laborRecords.some(record=>record.chainId===chainId&&!record.stageIds.includes(stepId)&&
    (record.partialStepId===stepId||record.spans.some(span=>span.stepId===stepId)))
}
export function beginLabor(s:LaborContext,chainId:string,now=Date.now()) {
  const chain=s.chains.find(item=>item.id===chainId)
  const step=chain&&currentStep(chain)
  if(!chain||!step)throw new Error('当前没有可开始的劳动阶段')
  if(s.timer||s.timerDrafts.length)migrateActiveLabor(s,now)
  if(s.labor?.chainId===chainId&&s.labor.stepId===step.id){
    resumeLabor(s,now)
    return
  }
  if(s.labor)endLabor(s,now)
  const start=safeNow(now,0)
  chain.startedAt??=start
  s.labor={id:crypto.randomUUID(),chainId,templateId:chain.template.id,title:chain.template.name,
    room:chain.scope||chain.template.room,category:chain.template.category,startedAt:start,activeSince:start,stepId:step.id,
    stageIds:[],spans:[],samples:[],partial:sessionStepWasPartial(s,chainId,step.id)}
}
export function pauseLabor(s:LaborState,now=Date.now()) {
  if(s.labor)closeSpan(s.labor,now)
}
export function resumeLabor(s:LaborContext,now=Date.now()) {
  const session=s.labor
  if(!session||session.activeSince!==undefined)return
  const chain=s.chains.find(item=>item.id===session.chainId)
  if(!chain||currentStep(chain)?.id!==session.stepId)throw new Error('请先查看任务的当前阶段')
  session.activeSince=safeNow(now,lastTime(session))
}
export function setLaborElapsed(s:LaborState,ms:number,now=Date.now()) {
  if(!timestamp(ms))throw new Error('请输入有效的实际分钟数')
  if(s.labor)s.labor.adjustmentMs=Math.round(ms)-rawElapsed(s.labor,now)
}
export function endLabor(s:LaborContext,now=Date.now(),completed=false) {
  const session=s.labor
  if(!session)return
  const end=safeNow(now,lastTime(session))
  closeSpan(session,end)
  delete s.labor
  if(!completed){
    const chain=s.chains.find(item=>item.id===session.chainId)
    if(chain&&chain.done===undefined&&!chain.skipped&&!chain.cancelled){
      const index=chain.template.steps.findIndex(step=>step.id===session.stepId)
      if(index>=0&&!chain.template.steps[index].wait&&chain.steps[index]?.status==='running')chain.steps[index].status='paused'
    }
  }
  const total=laborElapsedMs(session,end)
  if(!total&&!session.stageIds.length)return
  if(s.laborRecords.some(record=>record.id===session.id))return
  const record:LaborRecord={id:session.id,chainId:session.chainId,templateId:session.templateId,title:session.title,
    room:session.room,category:session.category,startedAt:session.startedAt,endedAt:end,spans:session.spans,
    source:session.legacy?'legacy':'timer',stageIds:session.stageIds,completed}
  if(!session.stageIds.includes(session.stepId))record.partialStepId=session.stepId
  if(session.adjustmentMs!==undefined)record.adjustedMs=total
  if(!session.legacy&&session.adjustmentMs===undefined&&session.samples.length>0)record.samples=session.samples
  s.laborRecords.push(record)
}
export function advanceLabor(s:LaborContext,chainId:string,previousStepId:string,durationKey:string,worked:boolean,comparable:boolean,now=Date.now()) {
  const session=s.labor
  if(!session||session.chainId!==chainId||session.stepId!==previousStepId)return
  const chain=s.chains.find(item=>item.id===chainId)
  if(!chain)return endLabor(s,now)
  const next=currentStep(chain)
  const hadClock=session.activeSince!==undefined
  const stop=safeNow(now,lastTime(session))
  closeSpan(session,stop)
  if(worked){
    session.stageIds.push(previousStepId)
    if(comparable&&!session.partial&&goodKey(durationKey)){
      const ms=sumSpans(session.spans.filter(span=>span.stepId===previousStepId))
      if(ms>0&&ms<=8*60*60*1000&&!session.samples.some(sample=>sample.key===durationKey))session.samples.push({key:durationKey,ms})
    }
  }
  if(!next)return endLabor(s,stop,chain.done!==undefined)
  session.stepId=next.id
  session.partial=sessionStepWasPartial(s,chainId,next.id)
  if(hadClock)session.activeSince=stop
}
export function reconcileLabor(s:LaborContext,now=Date.now()) {
  const session=s.labor
  if(!session)return s
  const chain=s.chains.find(item=>item.id===session.chainId)
  if(!chain){
    endLabor(s,session.spans.at(-1)?.end??session.startedAt)
  }else if(currentStep(chain)?.id!==session.stepId){
    endLabor(s,now,chain.done!==undefined)
  }
  return s
}
export function calibratedMinutes(s:LaborState,key:string):number|undefined {
  if(s.durationLocks[key])return
  const recent=s.laborRecords.filter(record=>record.source==='timer'&&!record.excludeCalibration&&record.adjustedMs===undefined&&record.samples?.some(sample=>sample.key===key))
    .sort((a,b)=>b.endedAt-a.endedAt).slice(0,5)
  if(recent.length<3)return
  const times=recent.map(record=>record.samples!.find(sample=>sample.key===key)!.ms).sort((a,b)=>a-b)
  const median=(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2
  return median/60000
}

export function migrateActiveLabor(s:LaborContext,now=Date.now()) {
  const legacy=s.timer
  const drafts=s.timerDrafts
  delete s.timer
  s.timerDrafts=[]
  if(!legacy&&!drafts.length)return s
  function fromLegacy(old:ActiveTimer):LaborSession {
    const chain=s.chains.find(c=>c.id===old.target.chainId)
    const stepId=(chain&&currentStep(chain)?.id)??old.target.stepId
    const stop=safeNow(old.status==='running'?now:old.endedAt??old.pausedAt??now,old.startedAt)
    const elapsed=Math.min(stop-old.startedAt,elapsedMs(old,stop))
    const end=old.startedAt+elapsed
    return {id:'legacy-timer:'+old.id,chainId:old.target.chainId,templateId:chain?.template.id??'legacy',
      title:old.target.title,room:chain?.scope??'全屋',category:chain?.template.category??'optional',startedAt:old.startedAt,
      stepId,spans:elapsed>0?[{start:old.startedAt,end,stepId}]:[],stageIds:[],samples:[],partial:true,legacy:true}
  }
  const active=s.labor
  for(const old of [...drafts,...(legacy?[legacy]:[])]){
    const migrated=fromLegacy(old)
    if(s.laborRecords.some(record=>record.id===migrated.id)||active?.id===migrated.id)continue
    const chain=s.chains.find(c=>c.id===migrated.chainId)
    if(!active&&old===legacy&&old.status!=='review'&&chain&&currentStep(chain)?.id===migrated.stepId){
      if(old.status==='running')migrated.activeSince=safeNow(now,lastTime(migrated))
      s.labor=migrated
      return s
    }
    s.labor=migrated
    endLabor(s,old.endedAt??old.pausedAt??now)
    if(active)s.labor=active
  }
  return s
}

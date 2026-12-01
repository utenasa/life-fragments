export type TimerAllocation = {stepId:string; durationKey:string; minutes:number}
export type TimerTarget = {
  chainId:string; stepId:string; durationKey:string; title:string
  allocations?:TimerAllocation[]
}
export type ActiveTimer = {
  id:string; target:TimerTarget; status:'running'|'paused'|'review'
  startedAt:number; pausedMs:number; pausedAt?:number; endedAt?:number
}
export type TimerRecord = {
  id:string; target:TimerTarget; startedAt:number; endedAt:number; recordedAt:number
  minutes:number; savedBaseline:boolean
}
export type TimerState = {
  timer?:ActiveTimer
  timerDrafts:ActiveTimer[]
  timerRecords:TimerRecord[]
  durations:Record<string,number>
}
type TimerChain = {
  id:string; template:{steps:{id:string;wait?:boolean}[]}
  steps:{status:string}[]; done?:number; skipped?:boolean; cancelled?:boolean
}
type TimerContext = TimerState & {chains?:TimerChain[]}

const validNumber = (value:unknown):value is number => typeof value==='number'&&Number.isFinite(value)&&value>=0
const text = (value:unknown):value is string => typeof value==='string'&&value.length>0
const key = (value:unknown):value is string => text(value)&&!['__proto__','constructor','prototype'].includes(value)
const object = (value:unknown):value is Record<string,unknown> => !!value&&typeof value==='object'&&!Array.isArray(value)
function isTarget(value:unknown):value is TimerTarget {
  if(!object(value)||!text(value.chainId)||!text(value.stepId)||!key(value.durationKey)||!text(value.title))return false
  const parts=value.allocations
  if(value.stepId!=='chain')return parts===undefined
  return Array.isArray(parts)&&parts.length>0&&parts.every(part=>object(part)&&text(part.stepId)&&key(part.durationKey)&&validNumber(part.minutes))
    &&new Set(parts.map(part=>part.stepId)).size===parts.length
}
export function isActiveTimer(value:unknown):value is ActiveTimer {
  if(!object(value)||!isTarget(value.target)||!text(value.id)||!validNumber(value.startedAt)||!validNumber(value.pausedMs))return false
  if(value.status==='running')return value.pausedAt===undefined&&value.endedAt===undefined
  if(value.status==='paused')return validNumber(value.pausedAt)&&value.pausedAt>=value.startedAt+value.pausedMs&&value.endedAt===undefined
  return value.status==='review'&&validNumber(value.endedAt)&&value.endedAt>=value.startedAt+value.pausedMs&&value.pausedAt===undefined
}
export function isTimerRecord(value:unknown):value is TimerRecord {
  return object(value)&&isTarget(value.target)&&text(value.id)&&validNumber(value.startedAt)&&validNumber(value.endedAt)
    &&value.endedAt>=value.startedAt&&validNumber(value.recordedAt)&&value.recordedAt>=value.endedAt
    &&validNumber(value.minutes)&&typeof value.savedBaseline==='boolean'
}
export const sameTimerTarget = (a:TimerTarget,b:TimerTarget) =>
  a.chainId===b.chainId&&a.stepId===b.stepId&&a.durationKey===b.durationKey

export function elapsedMs(timer:ActiveTimer,now=Date.now()) {
  const stop=timer.status==='running'?now:timer.status==='paused'?timer.pausedAt:timer.endedAt
  return Math.max(0,(stop??now)-timer.startedAt-timer.pausedMs)
}
function lookup(s:TimerState,id:string) {
  return s.timer?.id===id?s.timer:s.timerDrafts.find(timer=>timer.id===id)
}
function detach(s:TimerState,id:string) {
  if(s.timer?.id===id){
    const next=s.timerDrafts.pop()
    if(next)s.timer=next
    else delete s.timer
  }
  else s.timerDrafts=s.timerDrafts.filter(timer=>timer.id!==id)
}
function activate(s:TimerState,timer:ActiveTimer) {
  if(s.timer?.id===timer.id)return
  if(s.timer?.status==='running')throw new Error('请先暂停或结束正在运行的计时')
  s.timerDrafts=s.timerDrafts.filter(draft=>draft.id!==timer.id)
  if(s.timer)s.timerDrafts.push(s.timer)
  s.timer=timer
}
function position(chain:TimerChain,target:TimerTarget) {
  return chain.template.steps.findIndex(step=>step.id===target.stepId)
}
function validReference(chain:TimerChain,target:TimerTarget) {
  if(target.stepId!=='chain'){
    const index=position(chain,target)
    return index>=0&&!chain.template.steps[index].wait
  }
  return !chain.template.steps.some(step=>step.wait)
    &&!!target.allocations?.every(part=>chain.template.steps.some(step=>step.id===part.stepId))
}
function canRun(chain:TimerChain,target:TimerTarget) {
  if(chain.done!==undefined||chain.skipped||chain.cancelled||!validReference(chain,target))return false
  const index=chain.steps.findIndex(step=>step.status!=='completed'&&step.status!=='not_needed')
  if(index<0||!['ready','running','paused'].includes(chain.steps[index].status))return false
  return target.stepId==='chain'||index===position(chain,target)
}
function runningContext(s:TimerContext,target:TimerTarget) {
  if(!timerCanResume(s,target))throw new Error('这个步骤已无法继续计时，可以结束并确认已用时间')
}
export function timerCanResume(s:TimerContext,target:TimerTarget) {
  if(!s.chains)return true
  const chain=s.chains.find(candidate=>candidate.id===target.chainId)
  return !!chain&&canRun(chain,target)
}
export function startTimer(s:TimerContext,target:TimerTarget,now=Date.now()) {
  if(!isTarget(target))throw new Error('这个步骤暂无法计时')
  runningContext(s,target)
  const existing=[s.timer,...s.timerDrafts].find(timer=>timer&&sameTimerTarget(timer.target,target))
  if(existing)throw new Error('这个步骤已有一项计时，请继续或结束它')
  activate(s,{target:structuredClone(target),id:crypto.randomUUID(),status:'running',startedAt:now,pausedMs:0})
}
export function pauseTimer(s:TimerState,id:string,now=Date.now()) {
  const timer=s.timer
  if(timer?.id!==id||timer.status!=='running')return
  timer.pausedAt=Math.max(timer.startedAt+timer.pausedMs,now)
  timer.status='paused'
}
export function resumeTimer(s:TimerContext,id:string,now=Date.now()) {
  const timer=lookup(s,id)
  if(timer?.status!=='paused'||timer.pausedAt===undefined)return
  runningContext(s,timer.target)
  activate(s,timer)
  timer.pausedMs+=Math.max(0,now-timer.pausedAt)
  delete timer.pausedAt
  timer.status='running'
}
export function finishTimer(s:TimerState,id:string,now=Date.now()) {
  const timer=lookup(s,id)
  if(!timer||timer.status==='review')return
  const stop=Math.max(timer.startedAt+timer.pausedMs,timer.pausedAt??0,now)
  if(timer.pausedAt!==undefined)timer.pausedMs+=stop-timer.pausedAt
  timer.endedAt=stop
  timer.status='review'
  delete timer.pausedAt
}
export function cancelTimer(s:TimerState,id:string) {
  detach(s,id)
}

function saveDuration(s:TimerContext,timer:ActiveTimer,minutes:number) {
  const target=timer.target
  if(!target.allocations){s.durations[target.durationKey]=minutes;return}
  const chain=s.chains?.find(candidate=>candidate.id===target.chainId)
  // The submitted full-chain measurement is attributed to committed active steps.
  const allocations=target.allocations.filter(part=>!chain||
    chain.steps[chain.template.steps.findIndex(step=>step.id===part.stepId)]?.status!=='not_needed')
  if(!allocations.length)return
  const total=allocations.reduce((sum,part)=>sum+part.minutes,0)
  const portions=new Map<string,{minutes:number; count:number}>()
  allocations.forEach(part=>{
    const portion=portions.get(part.durationKey)??{minutes:0,count:0}
    portion.minutes+=total?minutes*(part.minutes/total):minutes/allocations.length
    portion.count++
    portions.set(part.durationKey,portion)
  })
  for(const [durationKey,portion] of portions)s.durations[durationKey]=portion.minutes/portion.count
}
export function recordTimer(s:TimerContext,id:string,minutes:number,saveBaseline:boolean,now=Date.now()) {
  const timer=lookup(s,id)
  if(!timer||timer.status!=='review'||timer.endedAt===undefined)return
  if(!validNumber(minutes))throw new Error('请输入有效的实际分钟数')
  const {target,startedAt,endedAt}=timer
  s.timerRecords.push({id,target,startedAt,endedAt,
    minutes,savedBaseline:saveBaseline,recordedAt:Math.max(endedAt,now)})
  if(saveBaseline)saveDuration(s,timer,minutes)
  detach(s,id)
}

export function reconcileTimer(s:TimerContext,now=Date.now()) {
  const ids=new Set<string>()
  const targets:TimerTarget[]=[]
  function keep(timer:ActiveTimer) {
    if(ids.has(timer.id)||targets.some(target=>sameTimerTarget(target,timer.target)))return false
    const chain=s.chains?.find(item=>item.id===timer.target.chainId)
    if(s.chains&&(!chain||!validReference(chain,timer.target)))return false
    ids.add(timer.id)
    targets.push(timer.target)
    return true
  }
  if(s.timer&&!keep(s.timer))delete s.timer
  s.timerDrafts=s.timerDrafts.filter(timer=>timer.status!=='running'&&keep(timer))
  if(!s.timer&&s.timerDrafts.length)s.timer=s.timerDrafts.pop()
  for(const timer of [s.timer,...s.timerDrafts]){
    if(!timer||timer.status==='review')continue
    const chain=s.chains?.find(candidate=>candidate.id===timer.target.chainId)
    if(chain&&!canRun(chain,timer.target))finishTimer(s,timer.id,now)
  }
  return s
}

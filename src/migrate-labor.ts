import {taskAliases,catalog,legacyCatalog,stepDurationKey} from './catalog.ts'
import type {AppState,StepInstance} from './engine.ts'
import {isLaborSession,type LaborRecord,type LaborSession} from './labor.ts'
import {dateAt} from './labor-history.ts'

function snapshot(state:AppState,chainId:string){
  return state.chains.find(chain=>chain.id===chainId)
}
const timerParts=(state:AppState,chainId:string)=>{
  const recordParts=state.timerRecords.filter(record=>record.target.chainId===chainId).map(record=>record.target)
  const active=[state.timer,...state.timerDrafts].filter(item=>item?.target.chainId===chainId).map(item=>item!.target)
  return [...recordParts,...active]
}
function measured(step:StepInstance){
  if(step.sample!==undefined)return Math.round(step.sample*60_000)
  return Math.round(step.ms)
}
export function mergeLegacyLabor(state:AppState){
  const ids=new Set(state.laborRecords.map(record=>record.id))
  function add(record:LaborRecord){
    if(ids.has(record.id))return
    state.laborRecords.push(record)
    ids.add(record.id)
  }
  for(const entry of state.legacy.entries){
    const prefilled=entry.partial?Math.max(1,Math.ceil(entry.task.minutes/2)):entry.task.minutes
    if(entry.minutes===prefilled||entry.minutes<=0||entry.at>=8640000000000000)continue
    const hour=dateAt(entry.day,12).getTime()
    add({id:'legacy-entry:'+entry.id,title:entry.task.name,room:entry.room.name==='卧室'?'主卧':entry.room.name,
      category:entry.task.type,startedAt:hour,endedAt:hour,spans:[],adjustedMs:Math.round(entry.minutes*60_000),
      source:'legacy',stageIds:[],completed:!entry.partial,excludeCalibration:true})
  }
  for(const entry of state.timerRecords){
    if(entry.minutes<=0)continue
    const chain=snapshot(state,entry.target.chainId)
    const elapsed=Math.round(entry.minutes*60_000)
    const stageIds=entry.target.allocations?.map(part=>part.stepId)??[entry.target.stepId]
    const spans=entry.endedAt-entry.startedAt===elapsed?[{start:entry.startedAt,end:entry.endedAt}]:[]
    add({id:'legacy-timer:'+entry.id,chainId:entry.target.chainId,templateId:chain?.template.id,title:entry.target.title,
      room:chain?.scope??'全屋',category:chain?.template.category??'legacy',startedAt:entry.startedAt,endedAt:entry.endedAt,
      spans,adjustedMs:elapsed,source:'legacy',stageIds,
      completed:!!chain?.done&&chain.template.steps.filter(step=>!step.wait).every(step=>stageIds.includes(step.id)),
      excludeCalibration:true})
  }
  for(const chain of state.chains){
    const timerTargets=timerParts(state,chain.id)
    const batches=[...(chain.batches??[]).map(batch=>batch.steps),chain.steps]
    batches.forEach((steps,batch)=>steps.forEach((step,index)=>{
      const definition=chain.template.steps[index]
      if(!definition||definition.wait||step.status!=='completed'||measured(step)<=0)return
      if(timerTargets.some(target=>target.stepId===definition.id||target.allocations?.some(part=>part.stepId===definition.id)))return
      const at=step.startedAt??chain.done??chain.startedAt??chain.created
      add({id:'legacy-stage:'+chain.id+':'+batch+':'+definition.id,chainId:chain.id,templateId:chain.template.id,
        title:chain.template.name+' · '+definition.label,room:chain.scope,category:chain.template.category,startedAt:at,endedAt:Math.max(at,chain.done??at),
        spans:[],adjustedMs:measured(step),source:'legacy',stageIds:[definition.id],completed:!!chain.done&&index===steps.length-1,
        excludeCalibration:true})
    }))
  }
}

const sameWork=new Set(['W03','W04','W06','W07','C01','C08','C09','C10','B01','K01'])
export function preserveManualCalibration(state:AppState){
  // Every entry in a schema-v3 duration override was explicitly confirmed by the user.
  for(const key of Object.keys(state.durations))state.durationLocks[key]=true
  for(const id of sameWork){
    const revised=catalog.find(task=>task.id===id)
    const calibration=state.chains.findLast(chain=>chain.template.id===id&&chain.template.version<3)
    const key=revised?.steps.length===1?revised.steps[0].durationKey:undefined
    if(!key||!calibration||Object.hasOwn(state.durations,key))continue
    const eligible=calibration.template.steps.filter(step=>!step.wait).map(step=>step.durationKey??stepDurationKey(id,step.id))
    if(!eligible.length||!eligible.every(part=>Object.hasOwn(state.durations,part)))continue
    state.durations[key]=Math.round(eligible.reduce((sum,part)=>sum+state.durations[part],0)*60_000)/60_000
    state.durationLocks[key]=true
  }
}

export function mapOldTaskSettings(
  disabled:string[], frequency:Record<string,number>,
){
  const mappedDisabled=new Set(disabled)
  const targets=new Set(Object.values(taskAliases))
  const currentIds=new Set(catalog.map(task=>task.id))
  for(const target of targets){
    if(legacyCatalog.some(task=>task.id===target))continue
    const inputs=Object.keys(taskAliases).filter(id=>taskAliases[id]===target)
    if(inputs.length&&inputs.every(id=>mappedDisabled.has(id)))mappedDisabled.add(target)
  }
  return {disabled:[...mappedDisabled],frequency:Object.fromEntries(Object.entries(frequency).filter(([id])=>currentIds.has(id)||!Object.hasOwn(taskAliases,id)))}
}

export function cancelUnstartedQueues(state:AppState){
  const durable=new Set([state.timer?.target.chainId,...state.timerDrafts.map(timer=>timer.target.chainId)])
  for(const chain of state.chains){
    if(chain.template.version>=3||chain.done!==undefined||chain.skipped||chain.cancelled||chain.startedAt!==undefined
      ||chain.covered.length||chain.batches?.length||durable.has(chain.id)||chain.steps.some(step=>
        ['completed','not_needed','running','paused','waiting','awaiting_confirmation'].includes(step.status)))continue
    chain.cancelled=true
  }
}

export function migrateV2StageClock(state:AppState){
  if(state.labor)return
  const candidates=state.chains.flatMap(chain=>{
    if(chain.done!==undefined||chain.cancelled||chain.skipped)return []
    const i=chain.steps.findIndex(step=>!['completed','not_needed'].includes(step.status))
    if(i<0||chain.template.steps[i].wait)return []
    const step=chain.steps[i]
    if(step.status!=='running'&&step.status!=='paused')return []
    return [{chain,step,stepId:chain.template.steps[i].id}]
  }).sort((a,b)=>(b.step.segmentAt??b.step.startedAt??b.chain.created)-(a.step.segmentAt??a.step.startedAt??a.chain.created))
  const selected=candidates[0]
  if(!selected)return
  const {chain,step,stepId}=selected
  const startedAt=step.startedAt??chain.startedAt??chain.created
  const session:LaborSession={
    id:'legacy-stage-clock:'+chain.id+':'+stepId,chainId:chain.id,templateId:chain.template.id,
    title:chain.template.name,room:chain.scope,category:chain.template.category,startedAt,stepId,
    spans:[],stageIds:[],samples:[],partial:true,legacy:true,
    ...(step.ms>0?{adjustmentMs:Math.round(step.ms)}:{}),
    ...(step.status==='running'?{activeSince:Math.max(startedAt,step.segmentAt??startedAt)}:{}),
  }
  if(isLaborSession(session))state.labor=session
}

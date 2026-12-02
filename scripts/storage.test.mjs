import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseBackup,restoreState} from '../src/backup.ts'
import {catalog,legacyCatalog,customTemplate,stepDurationKey} from '../src/catalog.ts'
import {begin,chainDuration,fresh} from '../src/engine.ts'
import {fresh as freshLegacy} from '../src/model.ts'
import {finishTimer,recordTimer,startTimer} from '../src/timer.ts'
import {laborElapsedMs} from '../src/labor.ts'
import {laborMilliseconds,laborParts} from '../src/labor-history.ts'

const now=new Date(2026,5,8,12).getTime()
const oldTask=id=>legacyCatalog.find(item=>item.id===id)
const task=id=>catalog.find(item=>item.id===id)
const plain=value=>JSON.parse(JSON.stringify(value))

function oldBackup(state,version){
  const {labor,laborRecords,durationLocks,...previous}=plain(state)
  const {budget,overrides,...settings}=previous.settings
  const stripKeys=t=>({...t,steps:t.steps.map(({durationKey,...step})=>step)})
  if(version===3)return {...previous,version,settings}
  const {timer,timerDrafts,timerRecords,durations,...source}=previous
  return {
    ...source,version,
    settings:{
      ...settings,
      estimates:{'W04:0':12},
      budget:25,
      energy:2,
      weeklyBudget:180,
      buffer:0.4,
      factors:[0.5,1,2,4],
      rooms:Object.fromEntries(Object.entries(settings.rooms).map(([room,settings])=>[room,{...settings,workload:3}])),
      custom:settings.custom.map(stripKeys),
    },
    chains:source.chains.map(c=>({...c,workload:2,template:stripKeys(c.template)})),
  }
}

test('old history, safety waits and explicit settings migrate without learning from ambiguous samples',()=>{
  const state=fresh(now)
  state.settings.frequency={L01:3}
  state.settings.minutes={washer:55}
  state.settings.robot=['客厅','玄关','阳台']
  state.settings.disabled=['W02']
  state.settings.rooms['阳台'].recovered=true
  state.settings.rooms['杂物间'].active=true
  state.settings.baseline[15]=11
  state.settings.theme='dark'

  const mirror=begin(state,oldTask('W04'),now)
  mirror.done=now+1000
  mirror.steps.forEach(step=>step.status='completed')
  mirror.steps[0].sample=18
  state.events.push({id:'record-1',date:'2026-06-08',at:mirror.done,template:'W04',scope:'卫生间',coverage:['卫生间'],source:'手动完成'})
  state.samples.push({id:'old-sample',template:'W04',step:'0',scope:'卫生间',workload:2,at:mirror.done,minutes:18})

  const washer=begin(state,oldTask('L01'),now)
  const waitIndex=washer.template.steps.findIndex(step=>step.wait)
  washer.startedAt=now
  washer.steps.forEach((step,i)=>{if(i<waitIndex)step.status='completed'})
  Object.assign(washer.steps[waitIndex],{status:'waiting',startedAt:now,expectedEndAt:now+55*60_000})
  state.plan.pick='missing'
  const queue=begin(state,oldTask('D04'),now)
  const old=oldBackup(state,2)
  const current=parseBackup(JSON.stringify(old),now+1000)

  assert.equal(current.version,4)
  assert.deepEqual(current.chains.find(c=>c.id===mirror.id),old.chains.find(c=>c.id===mirror.id))
  assert.deepEqual(current.chains.find(c=>c.id===washer.id),old.chains.find(c=>c.id===washer.id))
  assert.equal(current.chains.find(c=>c.id===queue.id).cancelled,true)
  assert.deepEqual(current.events,old.events)
  assert.deepEqual(current.samples,old.samples)
  assert.deepEqual(current.settings.frequency,{L01:3})
  assert.deepEqual(current.settings.minutes,{washer:55})
  assert.deepEqual(current.settings.robot,['客厅','玄关'])
  assert.deepEqual(current.settings.disabled,['W02'])
  assert.deepEqual(current.settings.rooms['阳台'],{active:true,recovered:true})
  assert.equal(current.settings.rooms['杂物间'].active,false)
  assert.equal(current.settings.theme,'dark')
  assert.equal(current.settings.baseline[15],11)
  assert.deepEqual(current.settings.budget,[13,15,15,15,25,30,27])
  assert.deepEqual(current.legacyEstimates,{'W04:0':12})
  assert.deepEqual(current.durations,{})
  assert.equal(current.plan.pick,undefined)
  assert.equal(current.laborRecords.length,1)
  assert.equal(laborMilliseconds(current.laborRecords[0]),18*60_000)
  assert.deepEqual(current.laborRecords[0].spans,[])
  assert.equal(chainDuration(current,begin(current,task('W04'),now)),3)
})

test('v2 custom instructions recover separate stages without rewriting an existing chain',()=>{
  const state=fresh(now)
  const custom={...customTemplate('Xfixture','桌面整理','按需','收好桌面。→擦拭桌面'),room:'客厅'}
  const truncated={...custom,steps:[{...custom.steps[0],label:'收好桌面'}]}
  state.settings.custom.push(truncated)
  begin(state,truncated,now)
  const old=oldBackup(state,2)
  const current=restoreState(old,now)
  assert.deepEqual(current.settings.custom[0].steps.map(step=>step.label),['收好桌面。','擦拭桌面'])
  assert.deepEqual(current.chains[0].template.steps,old.chains[0].template.steps)
})

test('oldest backups retain legacy entries but only count minutes that the user changed',()=>{
  const legacy=freshLegacy()
  legacy.entries.push({id:'legacy-work',day:'2026-06-08',at:now,task:legacy.tasks[0],room:legacy.rooms[0],minutes:24,partial:false,extra:false})
  legacy.entries.push({...legacy.entries[0],id:'prefilled',minutes:legacy.tasks[0].minutes})
  legacy.entries.push({...legacy.entries[0],id:'prefilled-part',partial:true,minutes:Math.max(1,Math.ceil(legacy.tasks[0].minutes/2))})
  const state=parseBackup(JSON.stringify(legacy),now)
  assert.equal(state.version,4)
  assert.deepEqual(state.legacy.entries.map(e=>e.id),['legacy-work','prefilled','prefilled-part'])
  assert.deepEqual(state.laborRecords.map(e=>e.id),['legacy-entry:legacy-work'])
  assert.equal(state.settings.baseline[15],10)
  assert.deepEqual(state.durations,{})
  assert.deepEqual(laborParts(state.laborRecords[0]),[{day:'2026-06-08',ms:24*60_000}])
  assert.deepEqual(parseBackup(JSON.stringify(state),now).laborRecords,state.laborRecords)
})

test('v3 preserves explicitly calibrated comparable work and the current labor across migration',()=>{
  const state=fresh(now)
  const mirror=begin(state,oldTask('W04'),now)
  const target={chainId:mirror.id,stepId:'chain',durationKey:'chain:W04',title:mirror.template.name,
    allocations:mirror.template.steps.map(step=>({stepId:step.id,durationKey:stepDurationKey('W04',step.id),minutes:10/3}))}
  startTimer(state,target,now)
  finishTimer(state,state.timer.id,now+60_000)
  recordTimer(state,state.timer.id,18,true,now+60_000)
  startTimer(state,target,now+61_000)
  const source=oldBackup(state,3)
  const current=parseBackup(JSON.stringify(source),now+62_000)

  const revised=task('W04')
  assert.equal(current.durations[revised.steps[0].durationKey],18)
  assert.equal(current.durationLocks[revised.steps[0].durationKey],true)
  assert.equal(current.timer,undefined)
  assert.equal(current.labor.chainId,mirror.id)
  assert.equal(current.laborRecords.length,1)
  assert.deepEqual(plain(current.timerRecords),source.timerRecords)
  assert.deepEqual(parseBackup(JSON.stringify(current),now+62_000).laborRecords,current.laborRecords)
  assert.throws(()=>parseBackup(JSON.stringify({...source,timerDrafts:[source.timer]})),/备份格式无效/)
})

test('v4 validates record timestamps and reconcile closes an orphan timer without clearing valid records',()=>{
  const state=fresh(now)
  state.laborRecords.push({id:'manual',title:'擦桌',room:'客厅',category:'整理与家具',source:'manual',
    stageIds:[],completed:true,startedAt:now,endedAt:now+1000,spans:[{start:now,end:now+1000}]})
  const clean=plain(state)
  assert.deepEqual(plain(parseBackup(JSON.stringify(clean),now)),clean)
  const invalid=structuredClone(clean)
  invalid.laborRecords[0].spans[0].end=now+5000
  assert.throws(()=>restoreState(invalid,now),/备份格式无效/)
  assert.throws(()=>restoreState({...clean,laborRecords:[...clean.laborRecords,...clean.laborRecords]},now),/备份格式无效/)
  const orphan={id:'orphan',chainId:'unknown',templateId:'W04',title:'清洁镜子',room:'卫生间',category:'weekly',startedAt:now,
    stepId:'work',spans:[{start:now,end:now+700,stepId:'work'}],stageIds:[],samples:[],partial:true}
  const recovered=restoreState({...plain(clean),labor:orphan},now+10_000)
  assert.equal(recovered.labor,undefined)
  assert.equal(recovered.laborRecords.length,2)
  assert.equal(laborMilliseconds(recovered.laborRecords.find(record=>record.id==='orphan')),700)
  const unsafe=plain(clean)
  unsafe.settings.overrides={L02:{...task('L02'),steps:[task('L02').steps[0]]}}
  assert.throws(()=>restoreState(unsafe,now),/备份格式无效/)
})


test('an old in-step clock preserves accumulated time and resumes from the actual running timestamp',()=>{
  const state=fresh(now)
  const chain=begin(state,oldTask('W04'),now)
  chain.startedAt=now
  Object.assign(chain.steps[0],{startedAt:now,status:'running',ms:7_000,segmentAt:now+10_000})
  const current=restoreState(oldBackup(state,2),now+15_000)
  assert.equal(current.labor.chainId,chain.id)
  assert.equal(laborElapsedMs(current.labor,now+15_000),12_000)
  assert.deepEqual(current.laborRecords,[])
  assert.equal(restoreState(plain(current),now+16_000).labor.id,current.labor.id)
})

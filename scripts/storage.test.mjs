import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseBackup,restoreState} from '../src/backup.ts'
import {catalog,customTemplate,stepDurationKey} from '../src/catalog.ts'
import {begin,chainDuration,fresh} from '../src/engine.ts'
import {fresh as freshLegacy} from '../src/model.ts'
import {finishTimer,recordTimer,startTimer} from '../src/timer.ts'

const now=new Date(2026,5,8,12).getTime()
const template=id=>catalog.find(item=>item.id===id)
const plain=value=>JSON.parse(JSON.stringify(value))

function v2Backup(state){
  const {timer,timerDrafts,timerRecords,durations,...previous}=plain(state)
  const stripKeys=t=>({...t,steps:t.steps.map(({durationKey,...step})=>step)})
  return {
    ...previous,
    version:2,
    settings:{
      ...previous.settings,
      estimates:{'W04:0':12},
      budget:25,
      energy:2,
      weeklyBudget:180,
      buffer:0.4,
      factors:[0.5,1,2,4],
      rooms:Object.fromEntries(Object.entries(previous.settings.rooms).map(([room,settings])=>[room,{...settings,workload:3}])),
      custom:previous.settings.custom.map(stripKeys),
    },
    chains:previous.chains.map(c=>({...c,workload:2,template:stripKeys(c.template)})),
  }
}

test('V2 migration keeps history, appliance waits and user settings without promoting timing samples',()=>{
  const s=fresh(now)
  s.settings.frequency={L01:3}
  s.settings.minutes={washer:55}
  s.settings.robot=['客厅','玄关']
  s.settings.disabled=['W02']
  s.settings.rooms['阳台'].recovered=true
  s.settings.baseline[15]=11
  s.settings.theme='dark'
  const mirror=begin(s,template('W04'),now)
  mirror.done=now+1
  mirror.steps.forEach(step=>step.status='completed')
  mirror.steps[0].sample=18
  s.events.push({
    id:'record-1',date:'2026-06-08',at:mirror.done,template:'W04',scope:'卫生间',coverage:['卫生间'],source:'手动完成',
  })
  s.samples.push({
    id:'old-sample',template:'W04',step:'0',scope:'卫生间',workload:2,at:mirror.done,minutes:18,
  })
  const washer=begin(s,template('L01'),now)
  const waitIndex=washer.template.steps.findIndex(step=>step.wait)
  washer.startedAt=now
  washer.steps.forEach((step,i)=>{if(i<waitIndex)step.status='completed'})
  Object.assign(washer.steps[waitIndex],{status:'waiting',startedAt:now,expectedEndAt:now+55*60_000})
  s.plan.pick='missing'
  const old=v2Backup(s)
  const current=parseBackup(JSON.stringify(old),now+1000)
  assert.equal(current.version,3)
  assert.deepEqual(current.chains,old.chains)
  assert.deepEqual(current.events,old.events)
  assert.deepEqual(current.samples,old.samples)
  assert.deepEqual(current.settings.frequency,{L01:3})
  assert.deepEqual(current.settings.minutes,{washer:55})
  assert.deepEqual(current.settings.robot,['客厅','玄关'])
  assert.deepEqual(current.settings.disabled,['W02'])
  assert.deepEqual(current.settings.rooms['阳台'],{active:true,recovered:true})
  assert.equal(current.settings.theme,'dark')
  assert.equal(current.settings.baseline[15],11)
  for(const removed of ['budget','energy','weeklyBudget','buffer','factors','estimates']){
    assert.equal(Object.hasOwn(current.settings,removed),false)
  }
  assert.deepEqual(current.legacyEstimates,{'W04:0':12})
  assert.deepEqual(current.durations,{})
  assert.equal(current.plan.pick,undefined)
  const restoredMirror=current.chains.find(chain=>chain.template.id==='W04')
  const predicted=chainDuration(current,restoredMirror)
  assert.equal(predicted,11)
})

test('V2 custom instructions recover separate stages without rewriting an existing chain',()=>{
  const s=fresh(now)
  const custom={...customTemplate('Xfixture','桌面整理','按需','收好桌面。→擦拭桌面'),room:'客厅'}
  const oldTemplate={...custom,steps:[{...custom.steps[0],label:'收好桌面'}]}
  s.settings.custom.push(oldTemplate)
  begin(s,oldTemplate,now)
  const old=v2Backup(s)
  const current=restoreState(old,now)
  assert.deepEqual(current.settings.custom[0].steps.map(step=>step.label),['收好桌面。','擦拭桌面'])
  assert.deepEqual(current.chains[0].template.steps,old.chains[0].template.steps)
})

test('oldest backups retain legacy completion entries and use original timing references',()=>{
  const legacy=freshLegacy()
  legacy.entries.push({
    id:'legacy-work',date:'2026-06-08',day:'2026-06-08',at:now,task:legacy.tasks[0],room:legacy.rooms[0],minutes:24,partial:false,extra:false,
  })
  const state=parseBackup(JSON.stringify(legacy),now)
  assert.equal(state.version,3)
  assert.equal(state.legacy.entries[0].id,'legacy-work')
  assert.deepEqual(state.durations,{})
  assert.equal(state.settings.baseline[15],10)
})

test('V3 exports preserve manual calibrations and remove invalid restored timer references',()=>{
  const s=fresh(now)
  const chain=begin(s,template('W04'),now)
  const stepId=chain.template.steps[0].id
  const target={chainId:chain.id,stepId,durationKey:stepDurationKey('W04',stepId),title:'镜子'}
  startTimer(s,target,now)
  finishTimer(s,s.timer.id,now+60_000)
  recordTimer(s,s.timer.id,0,true,now+60_000)
  startTimer(s,target,now+61_000)
  const backup=plain(s)
  const restored=parseBackup(JSON.stringify(backup),now+62_000)
  assert.deepEqual(plain(restored),backup)
  const orphan=parseBackup(JSON.stringify({...backup,chains:[]}),now+62_000)
  assert.equal(orphan.timer,undefined)
  assert.deepEqual(plain(orphan.timerRecords),backup.timerRecords)
  assert.deepEqual(orphan.durations,backup.durations)
  assert.throws(()=>parseBackup(JSON.stringify({...backup,timerDrafts:[backup.timer]})),/备份格式无效/)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {catalog} from '../src/catalog.ts'
import {activeIndex,begin,fresh,occupied,schedule} from '../src/engine.ts'
import {performChoreAction,startChoreLabor} from '../src/execution.ts'
import {
  advanceLabor,beginLabor,calibratedMinutes,endLabor,isLaborRecord,isLaborSession,laborElapsedMs,migrateActiveLabor,
  pauseLabor,reconcileLabor,resumeLabor,setLaborElapsed,
} from '../src/labor.ts'

const minute=60000
const origin=new Date(2026,11,1,23,57).getTime()

function task(id='chores',phaseIds=['first','second','wait','third']){
  return {id,scope:'客厅',template:{id,name:'测试家务',room:'客厅',category:'weekly',
    steps:phaseIds.map(id=>({id,...(id==='wait'?{wait:true}:{})}))},steps:phaseIds.map((_,index)=>({status:index?'locked':'ready'}))}
}
function state(chains=[task()]){
  return {chains,laborRecords:[],durationLocks:{},timerDrafts:[]}
}
function transition(chain,index,nextStatus='ready'){
  chain.steps[index].status='completed'
  if(chain.steps[index+1])chain.steps[index+1].status=nextStatus
  else chain.done=origin+6*minute
}

test('active wall-clock spans restore across reload and pause time is excluded',()=>{
  let s=state()
  beginLabor(s,'chores',origin)
  const id=s.labor.id
  beginLabor(s,'chores',origin+1)
  assert.equal(s.labor.id,id)
  pauseLabor(s,origin+2*minute)
  s=JSON.parse(JSON.stringify(s))
  assert.equal(isLaborSession(s.labor),true)
  assert.equal(laborElapsedMs(s.labor,origin+4*minute),2*minute)
  resumeLabor(s,origin+4*minute)
  endLabor(s,origin+5*minute)
  const [entry]=s.laborRecords
  assert.equal(isLaborRecord(entry),true)
  assert.deepEqual(entry.spans,[{start:origin,end:origin+2*minute,stepId:'first'},
    {start:origin+4*minute,end:origin+5*minute,stepId:'first'}])
  assert.equal(entry.completed,false)
  endLabor(s,origin+6*minute)
  assert.equal(s.laborRecords.length,1)
})

test('continuous phases share one record but appliance waiting stops it',()=>{
  const chain=task(),s=state([chain])
  beginLabor(s,chain.id,origin)
  transition(chain,0)
  advanceLabor(s,chain.id,'first','prepare',true,true,origin+minute)
  assert.equal(s.labor.stepId,'second')
  assert.equal(laborElapsedMs(s.labor,origin+2*minute),2*minute)
  transition(chain,1,'waiting')
  advanceLabor(s,chain.id,'second','launch',true,true,origin+3*minute)
  assert.equal(s.labor,undefined)
  assert.deepEqual(s.laborRecords[0].samples,[{key:'prepare',ms:minute},{key:'launch',ms:2*minute}])
  assert.deepEqual(s.laborRecords[0].stageIds,['first','second'])
  assert.throws(()=>beginLabor(s,chain.id,origin+4*minute),/可开始/)
  transition(chain,2)
  beginLabor(s,chain.id,origin+5*minute)
  transition(chain,3)
  advanceLabor(s,chain.id,'third','finish',true,true,origin+6*minute)
  assert.equal(s.laborRecords[1].completed,true)
  assert.equal(s.laborRecords[1].spans[0].end-s.laborRecords[1].spans[0].start,minute)
})

test('ending a partial unit then switching preserves labor without calibrating incomplete samples',()=>{
  const first=task('first',['work']),second=task('second',['work'])
  const s=state([first,second])
  beginLabor(s,first.id,origin)
  beginLabor(s,second.id,origin+minute)
  assert.equal(s.laborRecords[0].chainId,first.id)
  assert.equal(s.labor.chainId,second.id)
  beginLabor(s,first.id,origin+2*minute)
  assert.equal(s.labor.partial,true)
  transition(first,0)
  advanceLabor(s,first.id,'work','same-key',true,true,origin+3*minute)
  assert.equal(s.laborRecords.length,3)
  assert.equal(s.laborRecords[2].completed,true)
  assert.equal(s.laborRecords[2].samples,undefined)
})

test('manual adjustments affect recorded labor but are excluded from stage calibration',()=>{
  const chain=task('one',['work'])
  const s=state([chain])
  beginLabor(s,chain.id,origin)
  setLaborElapsed(s,3*minute,origin+minute)
  assert.equal(laborElapsedMs(s.labor,origin+2*minute),4*minute)
  transition(chain,0)
  advanceLabor(s,chain.id,'work','mirror',true,true,origin+3*minute)
  assert.equal(s.laborRecords[0].adjustedMs,5*minute)
  assert.equal(s.laborRecords[0].samples,undefined)
  for(const [index,minutes] of [7,15,11,9,13,5,99].entries()){
    const next=task('mirror-'+index,['work'])
    s.chains.push(next)
    const begin=origin+(index+1)*3600000
    beginLabor(s,next.id,begin)
    transition(next,0)
    advanceLabor(s,next.id,'work','mirror',true,true,begin+minutes*minute)
  }
  s.laborRecords.at(-1).excludeCalibration=true
  assert.equal(calibratedMinutes(s,'mirror'),11)
  s.durationLocks.mirror=true
  assert.equal(calibratedMinutes(s,'mirror'),undefined)
})

test('migrated active legacy time survives, uses original ID once, and remains separate from estimates',()=>{
  const chain=task()
  const s=state([chain])
  s.timer={id:'v2',target:{chainId:chain.id,stepId:'first',durationKey:'first',title:'旧计时'},status:'running',
    startedAt:origin,pausedMs:minute}
  migrateActiveLabor(s,origin+3*minute)
  assert.equal(s.timer,undefined)
  assert.equal(s.labor.id,'legacy-timer:v2')
  assert.equal(laborElapsedMs(s.labor,origin+4*minute),3*minute)
  migrateActiveLabor(s,origin+4*minute)
  endLabor(s,origin+4*minute)
  assert.equal(s.laborRecords.length,1)
  assert.equal(s.laborRecords[0].source,'legacy')
  assert.equal(s.laborRecords[0].samples,undefined)
  assert.equal(isLaborRecord(s.laborRecords[0]),true)
})

test('abandoned or stale timer stops on reconciliation and a backward clock yields no negative span',()=>{
  const chain=task()
  const s=state([chain])
  beginLabor(s,chain.id,origin)
  pauseLabor(s,origin-minute)
  assert.equal(laborElapsedMs(s.labor,origin),0)
  resumeLabor(s,origin-minute)
  chain.skipped=true
  reconcileLabor(s,origin+minute)
  assert.equal(s.labor,undefined)
  assert.equal(s.laborRecords[0].spans[0].end-s.laborRecords[0].spans[0].start,minute)
})


const template=id=>catalog.find(chore=>chore.id===id)

test('V3 one-start one-complete cat care creates one actual labor record',()=>{
  const s=schedule(fresh(origin),origin)
  const cat=s.chains.find(item=>item.template.id==='D06')
  assert.equal(cat.template.steps.length,1)
  startChoreLabor(s,cat.id,origin)
  performChoreAction(s,cat.id,'work','complete',origin+10*minute)
  performChoreAction(s,cat.id,'work','complete',origin+10*minute+1)
  assert.ok(cat.done)
  assert.equal(s.events.filter(event=>event.template==='D06').length,1)
  assert.equal(s.laborRecords.length,1)
  assert.equal(s.laborRecords[0].completed,true)
})

test('V3 laundry consecutive prep keeps its clock, rejects locked stages, and excludes both waits',()=>{
  const s=fresh(origin)
  const chain=begin(s,template('L01'),origin)
  startChoreLabor(s,chain.id,origin)
  const id=s.labor.id
  performChoreAction(s,chain.id,'sort','complete',origin+3*minute)
  assert.equal(s.labor.id,id)
  assert.equal(s.labor.stepId,'wash')
  performChoreAction(s,chain.id,'transfer','complete',origin+3*minute)
  assert.equal(s.labor.stepId,'wash')
  performChoreAction(s,chain.id,'wash','complete',origin+5*minute,25)
  assert.equal(s.labor,undefined)
  assert.deepEqual(s.laborRecords[0].stageIds,['sort','wash'])
  assert.equal(s.laborRecords[0].endedAt-origin,5*minute)
  assert.throws(()=>startChoreLabor(s,chain.id,origin+10*minute),/开始条件/)
  performChoreAction(s,chain.id,'washing','complete',origin+30*minute)
  startChoreLabor(s,chain.id,origin+31*minute)
  performChoreAction(s,chain.id,'transfer','complete',origin+33*minute,30)
  assert.equal(s.labor,undefined)
  assert.equal(s.laborRecords[1].endedAt-s.laborRecords[1].startedAt,2*minute)
  assert.throws(()=>startChoreLabor(s,chain.id,origin+34*minute),/开始条件/)
})

test('V3 bed strip cannot start until the user confirms the safety condition',()=>{
  const s=fresh(origin)
  const chain=begin(s,template('L02'),origin)
  assert.equal(chain.template.steps[activeIndex(chain)].id,'strip')
  assert.throws(()=>startChoreLabor(s,chain.id,origin),/开始条件/)
  assert.equal(s.labor,undefined)
  chain.bedConfirmed=true
  startChoreLabor(s,chain.id,origin)
  assert.equal(s.labor.stepId,'strip')
})

test('V3 ending labor before starting an appliance releases the appliance reservation',()=>{
  const s=schedule(fresh(origin),origin)
  const laundry=begin(s,template('L01'),origin)
  startChoreLabor(s,laundry.id,origin)
  performChoreAction(s,laundry.id,'sort','complete',origin+minute)
  assert.equal(s.labor.stepId,'wash')
  assert.equal(occupied(s,'washer','other'),true)
  endLabor(s,origin+2*minute)
  assert.equal(s.labor,undefined)
  assert.equal(occupied(s,'washer','other'),false)
  assert.equal(laundry.steps[1].status,'paused')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {cancelTimer,elapsedMs,finishTimer,isActiveTimer,isTimerRecord,pauseTimer,reconcileTimer,recordTimer,resumeTimer,
  startTimer,timerCanResume} from '../src/timer.ts'

const minute=60_000
const start=1_000_000
const target=(chainId,stepId='0',durationKey='mirror:wipe')=>({chainId,stepId,durationKey,title:'清洁镜子'})
const state=()=>({timerDrafts:[],timerRecords:[],durations:{}})

test('elapsed time uses timestamps across reload and excludes pauses and time spent on review',()=>{
  const s=state()
  startTimer(s,target('mirror'),start)
  const id=s.timer.id
  pauseTimer(s,id,start+4*minute)
  const restored=JSON.parse(JSON.stringify(s))
  assert.ok(isActiveTimer(restored.timer))
  assert.equal(elapsedMs(restored.timer,start+24*minute),4*minute)
  resumeTimer(restored,id,start+24*minute)
  assert.equal(elapsedMs(restored.timer,start+28*minute),8*minute)
  finishTimer(restored,id,start+29*minute)
  assert.equal(elapsedMs(restored.timer,start+80*minute),9*minute)
})

test('only one timer can run, paused timers can park, resume, or be reviewed',()=>{
  const s=state()
  startTimer(s,target('first'),start)
  const first=s.timer.id
  assert.throws(()=>startTimer(s,target('second'),start+minute),/请先暂停/)
  pauseTimer(s,first,start+minute)
  startTimer(s,target('second'),start+5*minute)
  const second=s.timer.id
  assert.equal(s.timerDrafts.length,1)
  assert.equal(s.timerDrafts[0].status,'paused')
  assert.throws(()=>resumeTimer(s,first,start+6*minute),/请先暂停/)
  finishTimer(s,first,start+6*minute)
  recordTimer(s,first,1,false,start+6*minute)
  assert.deepEqual(s.durations,{})
  assert.equal(s.timer.id,second)
  assert.equal(s.timer.status,'running')
  assert.equal(s.timerRecords[0].minutes,1)
  assert.ok(isTimerRecord(s.timerRecords[0]))
})

test('explicit repeat measurement overwrites a shared key; cancellation does not',()=>{
  const s=state()
  startTimer(s,target('old'),start)
  finishTimer(s,s.timer.id,start+18*minute)
  recordTimer(s,s.timer.id,18,true,start+18*minute)
  assert.equal(s.durations['mirror:wipe'],18)

  startTimer(s,target('cancelled'),start+25*minute)
  cancelTimer(s,s.timer.id)
  assert.equal(s.durations['mirror:wipe'],18)
  assert.equal(s.timerRecords.length,1)

  startTimer(s,target('different-mirror'),start+30*minute)
  finishTimer(s,s.timer.id,start+45*minute)
  recordTimer(s,s.timer.id,12,true,start+46*minute)
  assert.equal(s.durations['mirror:wipe'],12)
  assert.deepEqual(s.timerRecords.map(record=>record.minutes),[18,12])
})

test('completed work freezes for review, locked and waiting stages cannot start an active timer',()=>{
  const chain={id:'laundry',template:{steps:[{id:'0'},{id:'1',wait:true},{id:'2'}]},
    steps:[{status:'ready'},{status:'locked'},{status:'locked'}]}
  const s={...state(),chains:[chain]}
  assert.throws(()=>startTimer(s,target('laundry','1'),start),/无法继续计时/)
  assert.throws(()=>startTimer(s,target('laundry','2'),start),/无法继续计时/)
  startTimer(s,target('laundry'),start)
  chain.steps[0].status='completed'
  chain.steps[1].status='waiting'
  reconcileTimer(s,start+2*minute)
  assert.equal(s.timer.status,'review')
  assert.equal(elapsedMs(s.timer,start+12*minute),2*minute)
  assert.equal(timerCanResume(s,s.timer.target),false)
  recordTimer(s,s.timer.id,2,false,start+13*minute)
  assert.equal(chain.steps[1].status,'waiting')
  assert.deepEqual(s.durations,{})
})

test('whole-chain measurement sets an exact aggregate over the chosen necessary steps',()=>{
  const chain={id:'mirror',template:{steps:[{id:'0'},{id:'1'},{id:'2'}]},
    steps:[{status:'ready'},{status:'locked'},{status:'locked'}]}
  const s={...state(),chains:[chain]}
  startTimer(s,{...target('mirror','chain','chain:mirror'),allocations:[
    {stepId:'0',durationKey:'first',minutes:4},
    {stepId:'1',durationKey:'second',minutes:6},
    {stepId:'2',durationKey:'conditional',minutes:0},
  ]},start)
  chain.steps[2].status='not_needed'
  finishTimer(s,s.timer.id,start+18*minute)
  recordTimer(s,s.timer.id,18,true,start+18*minute)
  assert.equal(s.durations.first+s.durations.second,18)
  assert.equal(s.durations.conditional,undefined)
})

test('missing task references are removed and completed task timers retain accumulated work',()=>{
  const chain={id:'mirror',template:{steps:[{id:'0'}]},steps:[{status:'ready'}]}
  const s={...state(),chains:[chain]}
  startTimer(s,target('mirror'),start)
  chain.done=start+minute
  chain.steps[0].status='completed'
  reconcileTimer(s,start+minute)
  assert.equal(elapsedMs(s.timer,start+3*minute),minute)
  assert.ok(isActiveTimer(s.timer))
  s.chains=[]
  reconcileTimer(s,start+4*minute)
  assert.equal(s.timer,undefined)
})

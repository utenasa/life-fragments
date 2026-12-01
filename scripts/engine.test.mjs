import assert from 'node:assert/strict'
import test from 'node:test'
import {baselines,rows} from '../src/catalog-data.ts'
import {bins,catalog,weekly} from '../src/catalog.ts'
import {action,activeIndex,begin,configureBed,drawOptional,estimate,fresh,isCritical,open,occupied,recommend,schedule,timing,weeklyCount} from '../src/engine.ts'
import {parseBackup} from '../src/backup.ts'
import {fresh as legacyFresh} from '../src/model.ts'

const monday=new Date(2026,5,8,12).getTime()
const day=86400000
const minute=60000
const template=id=>catalog.find(t=>t.id===id)
const chain=(s,id)=>s.chains.find(c=>c.template.id===id&&open(c))
const finish=(s,c,now=monday)=>{while(open(c))action(s,c.id,activeIndex(c),'complete',now,30)}
test('all 87 chains, exact personal baseline values and core task totals',()=>{
  assert.equal(rows.length,87)
  assert.equal(new Set(rows.map(row=>row[0])).size,87)
  assert.deepEqual(Object.fromEntries('DLFCBWEPSKM'.split('').map(prefix=>[prefix,rows.filter(x=>x[0][0]===prefix).length])),{D:5,L:8,F:5,C:10,B:6,W:11,E:6,P:11,S:5,K:8,M:12})
  assert.deepEqual(baselines.map(x=>x[1]),[5,5,3,10,15,5,5,20,10,15,20,10,15,3,15,10,15,15,5,20,20,15,15,15,15,15,20,15,15,20,20])
  for(const [i, [name,minutes]] of baselines.entries()){
    assert.ok(name)
    const match=catalog.find(t=>t.steps.some(s=>s.baseline===i))
    assert.ok(match)
    assert.ok(Math.abs(match.steps.filter(s=>s.baseline===i).reduce((n,x)=>n+x.minutes,0)-minutes)<1e-9)
  }
  const total=(...ids)=>ids.flatMap(id=>template(id).steps).reduce((sum,s)=>sum+s.minutes,0)
  for(const [actual,expected] of [[total('D01','D02','D03','D04'),23],[total('L01'),45],[total('L02'),65],
    [total('F01'),33],[total('W01','W02','W03','W04','W07'),65]])assert.ok(Math.abs(actual-expected)<1e-9)
  assert.deepEqual(weekly,{L01:2,F01:2,L02:1,W01:1,W02:1,W03:1,W04:1,W07:1})
})
test('daily rollover, five bins, and unthrown trash survives two weeks',()=>{
  const s=schedule(fresh(monday),monday)
  assert.deepEqual(bins,['客厅 1','客厅 2','主卧','卫生间','阳台猫砂盆旁'])
  assert.deepEqual(s.chains.filter(c=>c.template.category==='daily').map(c=>c.template.id),['D01','D02','D03','D04'])
  finish(s,chain(s,'D04'))
  const pending=chain(s,'D05').id
  schedule(s,monday+14*day)
  assert.equal(chain(s,'D05').id,pending)
  assert.equal(s.chains.filter(c=>c.template.id==='D04').length,2)
  finish(s,chain(s,'D05'),monday+14*day)
  assert.equal(s.pendingTrash,false)
})
test('machine DAG, cross-midnight confirmation, shared resources, and idempotent completion',()=>{
  let s=schedule(fresh(monday),monday)
  let laundry=chain(s,'L01')
  const linens=chain(s,'L02')
  action(s,laundry.id,4,'complete',monday)
  assert.equal(laundry.steps[4].status,'locked')
  for(let i=0;i<3;i++)action(s,laundry.id,i,'complete',monday,1000)
  assert.equal(laundry.steps[3].status,'waiting')
  action(s,laundry.id,4,'complete',monday)
  assert.equal(laundry.steps[4].status,'locked')
  assert.equal(occupied(s,'washer',linens.id),true)
  linens.bedConfirmed=true
  for(let i=0;i<5;i++)action(s,linens.id,i,'complete',monday)
  assert.throws(()=>action(s,linens.id,5,'complete',monday,30),/设备正在使用/)
  s=parseBackup(JSON.stringify(s))
  laundry=chain(s,'L01')
  schedule(s,monday+day)
  assert.equal(laundry.steps[3].status,'awaiting_confirmation')
  action(s,laundry.id,3,'complete',monday+day)
  assert.equal(occupied(s,'washer',linens.id),true)
  assert.throws(()=>action(s,laundry.id,4,'cancel',monday+day),/安全续接/)
  action(s,laundry.id,4,'complete',monday+day,40)
  action(s,laundry.id,6,'complete',monday+day)
  assert.equal(laundry.steps[6].status,'locked')
  finish(s,laundry,monday+day)
  action(s,laundry.id,9,'complete',monday+day)
  assert.equal(weeklyCount(s,'L01','2026-06-08'),1)
  finish(s,chain(s,'L02'),monday+day)
  assert.equal(weeklyCount(s,'L02','2026-06-08'),1)
  assert.equal(weeklyCount(s,'L01','2026-06-08'),1)
})
test('weekly goals reset without accumulating and crossing weeks counts once',()=>{
  const s=schedule(fresh(monday),monday)
  finish(s,chain(s,'L01'))
  schedule(s,monday+6*day)
  const carry=chain(s,'L01')
  action(s,carry.id,0,'start',monday+6*day)
  schedule(s,monday+7*day)
  assert.equal(chain(s,'L01').id,carry.id)
  finish(s,carry,monday+7*day)
  assert.equal(weeklyCount(s,'L01','2026-06-08'),1)
  assert.equal(weeklyCount(s,'L01','2026-06-15'),1)
  schedule(s,monday+10*day)
  finish(s,chain(s,'L01'),monday+10*day)
  schedule(s,monday+13*day)
  assert.equal(weeklyCount(s,'L01','2026-06-15'),2)
  assert.equal(chain(s,'L01'),undefined)
})
test('litter safety, one-way deduplication and actual rolling interval',()=>{
  const s=schedule(fresh(monday),monday)
  const litter=chain(s,'P01')
  action(s,litter.id,0,'complete',monday)
  action(s,litter.id,1,'complete',monday)
  assert.equal(isCritical(litter),true)
  assert.equal(recommend(s,s.chains).id,litter.id)
  assert.throws(()=>action(s,litter.id,2,'cancel',monday),/安全续接/)
  finish(s,litter)
  assert.equal(s.events.find(x=>x.template==='D01').source,litter.id)
  schedule(s,monday+14*day)
  assert.equal(chain(s,'P01'),undefined)
  schedule(s,monday+15*day)
  assert.ok(chain(s,'P01'))
  finish(s,chain(s,'D01'),monday+15*day)
  assert.ok(chain(s,'P01'))
})
test('robot coverage persists across runs, and reset only credits matching scope',()=>{
  const s=schedule(fresh(monday),monday)
  const robot=chain(s,'F01'),reset=chain(s,'RESET')
  robot.batch=['玄关']
  for(let i=0;i<robot.steps.length;i++)action(s,robot.id,i,'complete',monday,30)
  assert.deepEqual(robot.covered,['玄关'])
  assert.equal(weeklyCount(s,'F01','2026-06-08'),0)
  assert.equal(activeIndex(reset),0)
  finish(s,robot,monday)
  assert.equal(weeklyCount(s,'F01','2026-06-08'),1)
})
test('prediction, samples isolated by workload, no-timer and pause/cross-night timing',()=>{
  const s=schedule(fresh(monday),monday), mirror=chain(s,'W04')
  const total=()=>mirror.steps.reduce((sum,_,i)=>sum+estimate(s,mirror,i).typical,0)
  mirror.workload=1
  assert.equal(total(),10)
  mirror.workload=2
  assert.equal(total(),18)
  mirror.workload=1
  action(s,mirror.id,0,'start',monday)
  action(s,mirror.id,0,'pause',monday+minute)
  action(s,mirror.id,0,'start',monday+20*minute)
  action(s,mirror.id,0,'complete',monday+21*minute)
  assert.equal(s.samples[0].minutes,2)
  assert.ok(total()<10)
  mirror.workload=2
  assert.equal(total(),18)
  action(s,mirror.id,1,'start',monday+22*minute)
  action(s,mirror.id,1,'complete',monday+day)
  assert.equal(mirror.steps[1].review,true)
  assert.equal(s.samples.length,1)
  timing(s,mirror,1,6,monday+day)
  assert.equal(s.samples.length,2)
  action(s,mirror.id,2,'complete',monday+day)
  assert.equal(s.samples.length,2)
})
test('pause and optional skip preserve active step; no need does not count; low budget keeps core targets',()=>{
  const s=schedule(fresh(monday),monday)
  s.settings.budget=1
  s.settings.energy=0
  drawOptional(s,monday,()=>0)
  assert.equal(s.plan.pick,undefined)
  assert.ok(recommend(s,s.chains.filter(c=>c.template.category==='weekly')))
  assert.equal(s.settings.frequency.L01,undefined)
  s.settings.budget=0
  s.settings.energy=2
  drawOptional(s,monday,()=>0)
  const c=s.chains.find(x=>x.id===s.plan.pick)
  action(s,c.id,0,'start',monday)
  action(s,c.id,0,'pause',monday+minute)
  action(s,c.id,0,'skip',monday+minute)
  assert.equal(c.steps[0].status,'paused')
  assert.equal(s.plan.pick,undefined)
  action(s,c.id,0,'none',monday+minute)
  assert.equal(s.events.some(e=>e.id===c.id),false)
})
test('backup round trip, invalid data rejection and legacy settings migration',()=>{
  const legacy=legacyFresh()
  legacy.theme='dark'
  legacy.reminders=[{id:'old',due:monday}]
  const s=parseBackup(JSON.stringify(legacy),monday)
  assert.equal(s.settings.theme,'dark')
  assert.deepEqual(s.legacy,legacy)
  begin(s,template('C01'),monday)
  schedule(s,monday)
  assert.deepEqual(parseBackup(JSON.stringify(s)),JSON.parse(JSON.stringify(s)))
  assert.throws(()=>parseBackup(JSON.stringify({...s,settings:{...s.settings,baseline:[]}})),/备份格式无效/)
  assert.throws(()=>parseBackup(JSON.stringify({...s,chains:[s.chains[0],s.chains[0]]})),/备份格式无效/)
})


test('without spare linens, stripping requires a safe window and refitting follows drying',()=>{
  const s=schedule(fresh(monday),monday)
  const linens=chain(s,'L02')
  configureBed(linens,true)
  assert.deepEqual(linens.template.steps.map(x=>x.id),['0','1','2','3','5','6','7','8','4','9','10'])
  action(s,linens.id,0,'complete',monday)
  action(s,linens.id,1,'complete',monday)
  assert.throws(()=>action(s,linens.id,2,'start',monday),/就寝前/)
  assert.throws(()=>action(s,linens.id,2,'complete',monday),/就寝前/)
  linens.bedConfirmed=true
  action(s,linens.id,2,'complete',monday)
  assert.equal(isCritical(linens),true)
  assert.equal(linens.steps[8].status,'locked')
  finish(s,linens)
  assert.equal(weeklyCount(s,'L02','2026-06-08'),1)
})

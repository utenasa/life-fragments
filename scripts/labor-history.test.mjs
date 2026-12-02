import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bounds,laborMilliseconds,laborParts,laborTotals,moveMonth,recordCategory,todayLaborMs} from '../src/labor-history.ts'

const at=(day,time)=>new Date(day+'T'+time).getTime()
const record=(id,day,begin,end,details={})=>({
  id,title:id,templateId:'W04',room:'卫生间',category:'weekly',source:'timer',stageIds:['work'],completed:true,
  startedAt:at(day,begin),endedAt:at(day,end),spans:[{start:at(day,begin),end:at(day,end)}],...details,
})

test('only active wall-time fragments enter their local date, including cross-midnight labor',()=>{
  const r=record('跨日','2026-06-08','23:55','23:59',{endedAt:at('2026-06-09','00:13'),
    spans:[{start:at('2026-06-08','23:55'),end:at('2026-06-09','00:03')},{start:at('2026-06-09','00:10'),end:at('2026-06-09','00:13')}]})
  assert.equal(laborMilliseconds(r),11*60_000)
  const totals=laborTotals([r],'2026-06-08','2026-06-10')
  assert.deepEqual(totals.byDay,{'2026-06-08':5*60_000,'2026-06-09':6*60_000})
  assert.equal(totals.total,11*60_000)
  assert.equal(todayLaborMs({laborRecords:[r]},at('2026-06-09','12:00')),6*60_000)
})

test('corrected time is prorated over known dates without losing milliseconds',()=>{
  const r=record('修正','2026-06-08','23:59','23:59',{
    endedAt:at('2026-06-09','00:01'),spans:[{start:at('2026-06-08','23:59'),end:at('2026-06-09','00:01')}],adjustedMs:70_001,
  })
  assert.equal(laborParts(r).reduce((sum,part)=>sum+part.ms,0),70_001)
  assert.equal(laborTotals([r],'2026-06-09','2026-06-10').total,35_000)
})

test('day, week, month and year use actual records only; group by room and chore type',()=>{
  const records=[
    record('a','2026-06-08','08:00','08:02'),
    record('b','2026-06-10','09:30','09:35',{templateId:'D06',room:'阳台',category:'daily'}),
    record('c','2026-06-22','17:00','17:08',{templateId:'P01',room:'阳台',category:'rolling'}),
    record('d','2026-07-01','12:00','12:03',{templateId:'K01',room:'厨房',category:'optional'}),
  ]
  const sum=unit=>laborTotals(records,...bounds('2026-06-10',unit))
  assert.equal(sum('day').total,5*60000)
  assert.equal(sum('week').total,7*60000)
  assert.equal(sum('month').total,15*60000)
  assert.equal(sum('year').total,18*60000)
  assert.equal(sum('year').byCategory.get('宠物照料'),13*60000)
  assert.equal(sum('year').byRoom.get('阳台'),13*60000)
  assert.equal(recordCategory(records[0]),'卫生间清洁')
  assert.equal(moveMonth('2026-01-31',1),'2026-02-28')
})


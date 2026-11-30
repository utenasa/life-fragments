import test from 'node:test'
import assert from 'node:assert/strict'
import {tasks} from '../src/data.ts'
import {fresh,draw,rollover,log,linkReminder,whole,followTask,dateKey} from '../src/model.ts'
test('132 presets and three exact levels',()=>{
 assert.equal(tasks.length,132)
 for(let level=0;level<3;level++)for(let i=0;i<100;i++)assert.equal(draw(fresh(),level,null,Date.now(),()=>i/100).task.level,level)
})
test('weighted distribution favors basics and overdue tasks',()=>{
 const s=fresh(), now=Date.now()
 const sample=(type,id)=>({...tasks[0],id,family:id,type,area:'全屋',cycle:3})
 const basic=sample('扫地','base'), other=sample('除尘','other')
 s.tasks=[basic,other]
 let picks=0
 for(let i=0;i<1000;i++)picks+=Number(draw(s,0,null,now,()=>i/1000).task.id==='base')
 assert.ok(picks>620&&picks<670)
 s.entries=log(s,{task:other,room:whole},2,false,true,now-12*86400000).entries
 assert.equal(draw(s,0,null,now,()=>.56).task.id,'other')
})
test('cooldown, reroll and fallback preserve eligibility',()=>{
 const s=fresh(), now=Date.now()
 const [a,b]=tasks.filter(t=>t.level===0&&t.area==='全屋'&&!t.needs.length)
 s.tasks=[a,b]
 const logged=log(s,{task:a,room:whole},2,false,false,now)
 assert.equal(draw(logged,0,null,now,()=>0).task.id,b.id)
 assert.equal(draw(logged,0,{task:b,room:whole},now,()=>0).task.id,a.id)
 logged.tasks=[a];assert.equal(draw(logged,0,null,now).task.id,a.id)
 logged.excluded=[a.type];assert.equal(draw(logged,0,null,now),null)
})
test('rooms and equipment determine eligibility',()=>{
 const s=fresh()
 const task=tasks.find(t=>t.area==='厨房')
 s.tasks=[task]
 s.rooms=[{id:'custom',name:'小厨房',type:'厨房'}]
 assert.equal(draw(s).room.name,'小厨房')
 s.features=[];assert.equal(draw(s),null)
 s.features=['独立厨房'];s.rooms=[];assert.equal(draw(s),null)
})
test('cross-day reset and linked laundry completion',()=>{
 const now=new Date(2026,10,30,23,50)
 const s={...fresh(),today:{day:dateKey(now),active:{task:tasks.find(t=>t.follow),room:whole}}}
 const logged=log(s,s.today.active,4,false,false,+now)
 assert.equal(logged.offers.length,1)
 const scheduled=linkReminder(logged,logged.offers[0],45,+now)
 assert.equal(scheduled.reminders[0].due,+now+45*60000)
 const next=rollover({...scheduled,today:s.today},new Date(2026,11,1))
 assert.equal(next.today.active,null);assert.equal(next.entries.length,1);assert.equal(next.reminders.length,1)
 const finished=log(next,{task:followTask,room:whole},5,false,true,+now+45*60000)
 assert.equal(finished.entries.filter(e=>!e.extra&&e.day===next.today.day).length,0)
 assert.equal(log(s,s.today.active,2,true).offers.length,0)
})

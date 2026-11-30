import {tasks,features,categories,type Task} from './data.ts'
export type Room={id:string;type:string;name:string}
export type Draw={task:Task;room:Room}
export type Entry=Draw & {id:string;at:number;day:string;minutes:number;partial:boolean;extra:boolean}
export type Reminder={id:string;due:number}
export const dateKey=(d=new Date())=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map((x,i)=>String(x).padStart(i?2:4,'0')).join('-')
export const fresh=()=>({version:1 as const,tasks,rooms:['玄关','卧室','客厅','卫生间','厨房'].map(type=>({id:type,type,name:type})),features:features.slice(0,2),excluded:[] as string[],entries:[] as Entry[],reminders:[] as Reminder[],offers:[] as string[],draws:[] as {day:string;area:string}[],count:1,level:0,theme:'auto',motion:true,remind:true,onboard:true,today:{day:dateKey(),active:null as Draw|null}})
export type State=ReturnType<typeof fresh>
export const rollover=(s:State,now=new Date()):State=>s.today.day===dateKey(now)?s:{...s,today:{day:dateKey(now),active:null}}
export const whole={id:'all',type:'全屋',name:'全屋'}
export function eligible(s:State,t:Task){
 return t.enabled&&!s.excluded.includes(t.type)&&t.needs.every(n=>s.features.includes(n))
}
export function reconcile(s:State):State{
 const active=s.today.active
 if(!active)return s
 const task=s.tasks.find(t=>t.id===active.task.id)
 const room=active.room.id===whole.id?whole:s.rooms.find(r=>r.id===active.room.id)
 return {...s,today:{...s.today,active:task&&room&&eligible(s,task)&&[room.type,room.id].includes(task.area)?{task,room}:null}}
}
export function draw(s:State,level=s.level,old=s.today.active,now=Date.now(),random=Math.random):Draw|null{
 const pool=s.tasks.filter(t=>t.level===level&&eligible(s,t)).flatMap(task=>(task.area==='全屋'?[whole]:s.rooms.filter(r=>r.type===task.area||r.id===task.area)).map(room=>({task,room})))
 if(!pool.length)return null
 const day=86400000
 const yesterday=new Date(now)
 yesterday.setDate(yesterday.getDate()-2)
 const past=s.draws.filter(d=>d.day>=dateKey(yesterday)&&d.day<dateKey(new Date(now)))
 const weights=pool.map(item=>{
   const {task,room}=item
   const last=s.entries.find(e=>e.task.family===task.family&&e.room.id===room.id)
   const age=last?(now-last.at)/day:task.cycle
   const recent=s.entries.some(e=>e.task.type===task.type&&now-e.at<day*2)
   const basic=[0,2,4,7].some(i=>categories[i]===task.type)
   return {item,ready:age>=task.cooldown,different:old?.task.id!==task.id||old?.room.id!==room.id,weight:(basic?1.8:1)*(1+Math.min(2,Math.max(0,age/task.cycle)))*(recent?.45:1)*(past.some(d=>d.area===room.type)?.5:1)}
 })
 const candidates=[weights.filter(x=>x.ready&&x.different),weights.filter(x=>x.different),weights].find(x=>x.length)!
 let threshold=random()*candidates.reduce((sum,x)=>sum+x.weight,0)
 return (candidates.find(x=>(threshold-=x.weight)<0)??candidates.at(-1)!).item
}
export function log(s:State,item:Draw,minutes:number,partial=false,extra=false,at=Date.now()):State{
 const id=crypto.randomUUID()
 return {...s,entries:[{...item,id,minutes,partial,extra,at,day:dateKey(new Date(at))},...s.entries],offers:item.task.follow&&!partial&&s.remind?[id,...s.offers]:s.offers,today:extra?s.today:{...s.today,active:null}}
}
export const followTask=tasks.find(t=>t.id==='p8-2')!
export const linkReminder=(s:State,id:string,minutes:number,now=Date.now()):State=>({...s,offers:s.offers.filter(x=>x!==id),reminders:s.remind&&s.offers.includes(id)&&minutes>0?[...s.reminders,{id,due:now+minutes*60000}]:s.reminders})

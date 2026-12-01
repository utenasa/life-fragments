import {fresh,type State} from './model.ts'
import {categories,features,areas} from './data.ts'
let connection:Promise<IDBDatabase>|undefined
function database(){
 return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
 const request=indexedDB.open('life-fragments',1)
 request.onupgradeneeded=()=>request.result.createObjectStore('app')
 request.onsuccess=()=>resolve(request.result)
 request.onerror=()=>reject(request.error)
 })
}
export async function load():Promise<State>{
 const request=(await database()).transaction('app').objectStore('app').get('state')
 return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result??fresh());request.onerror=()=>reject(request.error)})
}
export async function change(update:(s:State)=>State):Promise<State>{
 const tx=(await database()).transaction('app','readwrite')
 const store=tx.objectStore('app')
 const request=store.get('state')
 let result:State
 return new Promise((resolve,reject)=>{
  request.onsuccess=()=>{try{result=update(request.result??fresh());store.put(result,'state')}catch(e){reject(e);tx.abort()}}
  tx.oncomplete=()=>resolve(result)
  tx.onabort=()=>reject(tx.error??new Error('保存中断'))
 })
}
const str=(x:unknown)=>typeof x==='string'&&x.length>0
const num=(x:unknown,min=0,max=100000)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max
const list=(x:unknown,check:(v:any)=>boolean)=>Array.isArray(x)&&x.every(check)
const bool=(x:unknown)=>typeof x==='boolean'
const room=(r:any)=>!!r&&str(r.id)&&str(r.name)&&[...areas,'全屋'].includes(r.type)
const task=(t:any)=>!!t&&[t.id,t.family,t.name,t.area,t.standard].every(str)&&categories.includes(t.type)&&[0,1,2].includes(t.level)&&num(t.minutes,1)&&num(t.cycle,1)&&num(t.cooldown)&&list(t.needs,x=>features.includes(x))&&bool(t.enabled)&&bool(t.follow)
const item=(a:any)=>!!a&&room(a.room)&&task(a.task)
const day=(d:unknown)=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)
export function parseBackup(text:string):State{
 const s=JSON.parse(text)
 if(!s||s.version!==1||!list(s.rooms,room)||!list(s.tasks,task)||!list(s.features,x=>features.includes(x))||!list(s.excluded,x=>categories.includes(x))||
 !list(s.entries,e=>item(e)&&str(e.id)&&num(e.at,0,8.64e15)&&day(e.day)&&num(e.minutes)&&bool(e.partial)&&bool(e.extra))||
 !list(s.reminders,r=>!!r&&str(r.id)&&num(r.due,0,8.64e15))||!list(s.offers,str)||!list(s.draws,d=>!!d&&day(d.day)&&str(d.area))||
 ![1,2,3].includes(s.count)||![0,1,2].includes(s.level)||!['auto','light','dark'].includes(s.theme)||![s.motion,s.remind,s.onboard].every(bool)||!s.today||!day(s.today.day)||(s.today.active!==null&&!item(s.today.active)))throw new Error('备份格式无效或版本不受支持')
 for(const items of [s.tasks,s.rooms,s.entries,s.reminders])if(new Set(items.map((x:{id:string})=>x.id)).size!==items.length)throw new Error('备份中存在重复记录')
 return s
}

import {fresh as freshApp,type AppState} from './engine.ts'
export async function transact(update:(state:AppState)=>AppState,clearLegacy=false):Promise<AppState>{
 const tx=(await database()).transaction('app','readwrite')
 const store=tx.objectStore('app')
 const prior=store.get('state')
 const current=store.get('chains-v2')
 let result:AppState
 return new Promise((resolve,reject)=>{
  current.onsuccess=()=>{
   try {
    result=update(current.result??freshApp(Date.now(),prior.result))
    store.put(result,'chains-v2')
    if(clearLegacy)store.delete('state')
   } catch(error) {
    reject(error)
    tx.abort()
   }
  }
  tx.oncomplete=()=>resolve(result)
  tx.onabort=()=>reject(tx.error??new Error('保存中断'))
 })
}

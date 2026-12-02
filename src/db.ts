import {reconcileState,restoreState} from './backup.ts'
import {fresh,type AppState} from './engine.ts'

let connection:Promise<IDBDatabase>|undefined
function database(){
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('life-fragments',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('app')
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>{db.close();connection=undefined}
      resolve(db)
    }
    request.onerror=()=>{connection=undefined;reject(request.error)}
  })
}

// Keep the existing record key so that the schema upgrade and the first user edit are atomic.
const appKey='chains-v2'
export async function transact(update:(state:AppState)=>AppState,clearLegacy=false):Promise<AppState>{
  const tx=(await database()).transaction('app','readwrite')
  const store=tx.objectStore('app')
  const prior=store.get('state')
  const current=store.get(appKey)
  let result:AppState
  return new Promise((resolve,reject)=>{
    current.onsuccess=()=>{
      try {
        const raw=current.result
        const before:AppState=raw?.version===4?reconcileState(raw)
          :raw!==undefined||prior.result!==undefined?restoreState(raw??prior.result):fresh()
        result=reconcileState(update(before))
        store.put(result,appKey)
        if(clearLegacy)store.delete('state')
      }catch(error){
        reject(error)
        tx.abort()
      }
    }
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(tx.error??new Error('保存中断'))
  })
}

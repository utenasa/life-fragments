import {action,activeIndex,canStartLabor,durationInfo,open,prepareRobotRoom,type AppState,type ChainInstance} from './engine.ts'
import {advanceLabor,beginLabor,endLabor} from './labor.ts'

type Verb=Parameters<typeof action>[3]

export function startChoreLabor(s:AppState,chainId:string,now=Date.now()) {
  const chain=s.chains.find(instance=>instance.id===chainId)
  if(!chain||!canStartLabor(s,chain))throw new Error('请先满足该阶段的开始条件')
  beginLabor(s,chainId,now)
  reserveStartedPhase(chain)
}

function reserveStartedPhase(chain:ChainInstance) {
  const index=activeIndex(chain)
  const def=chain.template.steps[index]
  if(def.machine||chain.template.id==='P01'&&(def.id==='empty'||def.id==='1'))chain.steps[index].status='running'
}
function performTransition(
  s:AppState,chain:ChainInstance,index:number,worked:boolean,now:number,transition:()=>void,
){
  const step=chain.template.steps[index]
  const {durationKey,source}=durationInfo(s,chain,index)
  const comparable=(chain.steps[index].remaining??1)===1&&!source.startsWith('已抵扣')&&
    !chain.credits?.some(credit=>credit==='pet-trash'||credit.startsWith('clothes-'))
  transition()
  if(!open(chain)||chain.template.steps[activeIndex(chain)]?.id!==step.id){
    advanceLabor(s,chain.id,step.id,durationKey,worked,comparable,now)
    if(s.labor?.chainId===chain.id&&s.labor.activeSince!==undefined){
      if(canStartLabor(s,chain))reserveStartedPhase(chain)
      else endLabor(s,now)
    }
  }
}
export function performChoreAction(s:AppState,chainId:string,stepId:string,verb:Verb,now:number=Date.now(),delay?:number) {
  const chain=s.chains.find(instance=>instance.id===chainId)
  if(!chain||!open(chain))return
  const index=activeIndex(chain)
  if(chain.template.steps[index]?.id!==stepId)return
  performTransition(s,chain,index,verb==='complete'&&!chain.template.steps[index].wait,now,
    ()=>{action(s,chainId,index,verb,now,delay)})
}
export function finishRobotRoom(s:AppState,chainId:string,room:string,now=Date.now()) {
  const chain=s.chains.find(item=>item.id===chainId)
  if(!chain||!open(chain))return
  const index=activeIndex(chain)
  if(chain.template.steps[index]?.id!=='prepare')return
  performTransition(s,chain,index,true,now,()=>{prepareRobotRoom(s,chainId,room,now)})
}

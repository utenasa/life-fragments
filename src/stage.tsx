import {useState} from 'react'
import {bins} from './catalog.ts'
import {activeIndex,canStartLabor,chainDuration,configureBed,durationInfo,isCritical,occupied,open,setAirDry,type AppState,type ChainInstance} from './engine.ts'
import {finishRobotRoom,performChoreAction,startChoreLabor} from './execution.ts'
import {LaborControls} from './timer-ui.tsx'
import type {Update} from './main.tsx'

export const stageStatus:Record<string,string>={locked:'稍后解锁',ready:'可以做',running:'进行中',paused:'已暂停',waiting:'设备运行中',awaiting_confirmation:'等待确认',completed:'已完成',not_needed:'无需处理',cancelled:'已取消'}
export const localTime=(time:number)=>new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
export function formatMinutes(minutes:number){
  if(minutes===0)return '0 分钟'
  if(minutes<1)return '少于 1 分钟'
  return new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(minutes)+' 分钟'
}

export function Stage({s,c,update,now,compact=false,onExecute}:{s:AppState;c:ChainInstance;update:Update;now:number;compact?:boolean;onExecute?:()=>void}){
  const i=activeIndex(c)
  const step=c.steps[i], def=c.template.steps[i], next=c.template.steps[i+1]
  const [delay,setDelay]=useState('')
  if(!step||!def)return null
  const estimate=durationInfo(s,c,i)
  const simple=c.steps.length===1
  const resource=next?.machine==='dryer'&&c.air?'air':next?.machine
  const activeResource=def.machine==='dryer'&&c.air?'air':def.machine
  const canWork=['ready','running','paused'].includes(step.status)&&!def.wait
  const canStart=canStartLabor(s,c)
  const canMarkNone=!isCritical(c)&&!def.wait&&c.template.tier!==1&&(c.template.category!=='daily'||c.template.id==='D05'||c.template.id==='D04'&&i===0)
  const blockReason=canWork&&!canStart?(
    c.template.id==='L02'&&['2','strip'].includes(def.id)&&!c.bedConfirmed?(c.fallbackBed?'请先勾选确认能在睡前洗烘并铺回。':'请先勾选确认已备好干净床品。'):
    def.guard==='floor-material'&&!c.materialConfirmed?'请先勾选确认地面材质适用。':
    activeResource&&occupied(s,activeResource,c.id)?({washer:'洗衣机',dryer:'烘干机',air:'晾晒区',robot:'扫拖机器人'}[activeResource]+'正在另一项家务中使用'+(c.template.id==='L01'&&(def.id==='transfer'||def.id==='4')?'，可先处理该家务或勾选「改为自然晾干」。':'，请先完成或释放后再开始。')):''
  ):''
  const session=s.labor?.chainId===c.id?s.labor:undefined
  const acting=!!session
  const strip=def.id==='strip'||def.id==='2'
  const prepare=def.id==='prepare'||def.id==='0'
  const oldBedPrep=c.template.id==='L02'&&['0','1'].includes(def.id)
  const act=(verb:Parameters<typeof performChoreAction>[3],minutes?:number)=>
    void update(state=>performChoreAction(state,c.id,def.id,verb,Date.now(),minutes))
  const complete=()=>{
    const minutes=next?.wait&&!next.passive?(delay?Number(delay):resource?s.settings.minutes[resource]:undefined):undefined
    act('complete',minutes)
  }
  const edit=(change:(chain:ChainInstance)=>void)=>void update(state=>{
    const live=state.chains.find(item=>item.id===c.id)
    if(live&&open(live)&&live.template.steps[activeIndex(live)]?.id===def.id)change(live)
  })
  const begin=()=>{
    if(!simple&&compact&&onExecute){onExecute();return}
    void update(state=>startChoreLabor(state,c.id))
  }
  let hints=def.hints??(simple?[c.template.instructions]:[])
  if(c.template.id==='D06'){
    hints=hints.filter(hint=>!c.credits?.includes('litter')||!hint.includes('铲猫砂'))
    if(c.credits?.includes('pet-trash'))hints=hints.map(hint=>hint.replace('及猫砂盆旁垃圾桶',''))
  }
  return <article className="panel stage" data-chain={c.template.id} data-step={def.id}>
    <div className="stage-head">
      <div>
        <div className="eyebrow">{c.scope}{c.extra?' · 额外执行':''}{isCritical(c)?' · 优先续接':''}</div>
        <h3>{c.template.name}</h3>
        {!simple&&<p className="stage-label">{def.label}</p>}
        {!def.wait&&<p className="muted stage-meta">{estimate.minutes?'预计 '+formatMinutes(estimate.minutes):'顺手处理'}
          {!simple&&' · 整链剩余 '+formatMinutes(chainDuration(s,c,true))}</p>}
      </div>
    </div>
    {c.template.id==='D06'&&c.credits?.includes('litter')&&<p className="stage-note">本次铲砂已由彻底换砂抵扣，仍需换水及检查猫粮。</p>}
    {c.template.id==='D04'&&<label className="check"><input type="checkbox" checked={s.urgentTrash} onChange={event=>{
      const checked=event.currentTarget.checked
      void update(x=>{x.urgentTrash=checked})
    }}/> 有易腐或有异味垃圾</label>}
    {c.template.id==='L02'&&(strip||oldBedPrep)&&!acting&&<label className="check"><input type="checkbox" checked={!!c.fallbackBed} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>configureBed(live,checked))
    }}/> 无备用床品</label>}
    {c.template.id==='L02'&&strip&&<label className="check"><input type="checkbox" checked={!!c.bedConfirmed} disabled={acting} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>{live.bedConfirmed=checked})
    }}/>{c.fallbackBed?'确认可以在睡前洗烘并铺回':'已备好干净床品'}</label>}
    {c.template.id==='L01'&&(def.id==='wash'||def.id==='2')&&<details className="sub-card">
      <summary>本批衣物选项</summary>
      <label className="check"><input type="checkbox" checked={!!c.towelsIncluded} onChange={event=>{
        const checked=event.currentTarget.checked
        edit(live=>{live.towelsIncluded=checked})
      }}/> 这批包含需要清洗的毛巾浴巾</label>
    </details>}
    {c.template.id==='L01'&&(def.id==='transfer'||def.id==='4')&&<label className="check"><input type="checkbox" checked={!!c.air} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>setAirDry(live,checked))
    }}/> 改为自然晾干</label>}
    {c.template.id==='F03'&&i===0&&<label className="check"><input type="checkbox" checked={!!c.materialConfirmed} disabled={acting} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>{live.materialConfirmed=checked})
    }}/> 已确认地面材质适用</label>}
    {c.template.id==='F01'&&prepare&&!compact&&<details className="sub-card"><summary>本次清扫范围</summary>
      {c.target.filter(r=>!c.covered.includes(r)).map(r=><label className="check" key={r}><input type="checkbox" checked={c.batch.includes(r)} disabled={acting||c.batch.length===1&&c.batch.includes(r)} onChange={event=>{
        const checked=event.currentTarget.checked
        edit(live=>{
          if(checked)live.batch=[...new Set([...live.batch,r])]
          else if(live.batch.length>1)live.batch=live.batch.filter(x=>x!==r)
        })
      }}/>{r}</label>)}</details>}
    {c.template.id==='F01'&&def.id==='prepare'&&!compact&&<details className="sub-card"><summary>分房间保存地面整理</summary><div className="actions">
      {c.batch.map(r=><button key={r} type="button" className="btn-tinted" disabled={c.preparedRooms?.includes(r)} onClick={()=>void update(state=>finishRobotRoom(state,c.id,r))}>{c.preparedRooms?.includes(r)?r+'已整理':'已整理'+r}</button>)}
    </div></details>}
    {next?.wait&&!next.passive&&(!compact||acting)&&<label className="field">预计运行（分钟）<input type="number" inputMode="numeric" min="1" max="14400" placeholder={String(resource?s.settings.minutes[resource]??'按实际填写':'按实际填写')} value={delay} onChange={e=>setDelay(e.currentTarget.value)}/></label>}
    {step.expectedEndAt!==undefined&&<p className="stage-note">{now>=step.expectedEndAt?'预计时间已到，请检查设备':`约剩 ${Math.ceil((step.expectedEndAt-now)/60000)} 分钟`} · {localTime(step.expectedEndAt)}</p>}
    {acting&&session&&(!compact||simple)&&<LaborControls session={session} update={update} compact={simple}/>}
    {blockReason&&<p className="stage-note warn">{blockReason}</p>}
    <div className="actions">
      {def.wait?<button className="primary" onClick={complete}>确认实际结束</button>:canWork&&<>
        {(!acting||!simple&&compact)&&<button className="primary" disabled={!canStart&&(simple||!compact)} onClick={begin}>
          {!simple&&compact?c.startedAt?'继续家务':'查看并开始':s.labor&&!acting?'结束原计时并开始':'开始'}
        </button>}
        {acting&&(!compact||simple)&&<button className="primary" disabled={!canStart} onClick={complete}>
          {next?.wait&&!next.passive?'设备已开始，进入等待':simple?'完成':'完成阶段'}
        </button>}
        {!acting&&c.template.id==='D05'&&<button className="btn-tinted" onClick={complete}>顺路带走，确认完成</button>}
      </>}
      {canMarkNone&&!acting&&<button className="quiet" onClick={()=>act('none')}>无需处理</button>}
      {c.template.id==='F01'&&def.id==='prepare'&&(!compact||acting)&&<button className="btn-tinted" onClick={()=>act('condition')}>地面已整洁，跳过整理</button>}
      {c.template.id==='F03'&&def.id==='prepare'&&c.materialConfirmed&&c.credits?.includes('dust')&&
        <button className="btn-tinted" onClick={()=>act('already')}>确认材质，前置除尘已抵扣</button>}
      {c.template.id==='L03'&&def.optional&&(!compact||acting)&&<button className="btn-tinted" onClick={()=>act('condition')}>这个区域没有衣物</button>}
      {c.template.id==='D03'&&step.status==='ready'&&(i===1||i===2)&&<button className="btn-tinted" onClick={()=>act('condition')}>{i===1?'饭碗无需清洗':'猫粮够了'}</button>}
    </div>
    {(hints.length>0||c.template.id==='D04'&&i===0)&&<details className="sub-card stage-hints"><summary>操作提示</summary>
      {c.template.id==='D04'&&i===0&&<p className="muted">涉及位置：{bins.filter(bin=>!c.credits?.includes('pet-trash')||!bin.includes('阳台')).join('、')}，以及食物垃圾。</p>}
      {hints.length>0&&<ul>{hints.map((hint,n)=><li key={n}>{hint}</li>)}</ul>}
      {c.template.id==='D06'&&!c.credits?.includes('pet-trash')&&<label className="check"><input type="checkbox" checked={!!c.petTrashHandled} onChange={event=>{
        const checked=event.currentTarget.checked
        edit(live=>{live.petTrashHandled=checked})
      }}/> 本次已处理猫砂盆旁的垃圾桶</label>}
    </details>}
    {!simple&&!compact&&<details className="sub-card"><summary>完整家务链</summary>
      <ol>{c.template.steps.map((part,n)=><li key={part.id}>{part.label} · {stageStatus[c.steps[n].status]}</li>)}</ol>
      <p>{c.template.instructions}</p>
    </details>}
  </article>
}

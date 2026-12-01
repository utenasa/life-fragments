import {useState} from 'react'
import {bins} from './catalog.ts'
import {action,activeIndex,canRecommend,configureBed,durationInfo,isCritical,open,type AppState,type ChainInstance} from './engine.ts'
import {StageTimer} from './timer-ui.tsx'
import {timerCanResume} from './timer.ts'
import type {Update} from './main.tsx'

export const stageStatus:Record<string,string>={locked:'稍后解锁',ready:'可以做',running:'进行中',paused:'已暂停',waiting:'设备运行中',awaiting_confirmation:'等待确认',completed:'已完成',not_needed:'无需处理',cancelled:'已取消'}
export const localTime=(time:number)=>new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
export function formatMinutes(minutes:number){
  if(minutes===0)return '0 分钟'
  if(minutes<1)return '少于 1 分钟'
  return new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(minutes)+' 分钟'
}

export function Stage({s,c,update,now,compact=false}:{s:AppState;c:ChainInstance;update:Update;now:number;compact?:boolean}){
  const i=activeIndex(c)
  const step=c.steps[i], def=c.template.steps[i], next=c.template.steps[i+1]
  const [delay,setDelay]=useState('')
  if(!step)return null
  const estimate=durationInfo(s,c,i)
  const resource=next?.machine==='dryer'&&c.air?'air':next?.machine
  const canWork=['ready','running','paused'].includes(step.status)
  const safetyConfirmed=c.template.id!=='L02'||def.id!=='2'||c.bedConfirmed
  const canMarkNone=!isCritical(c)&&!def.wait&&(c.template.category!=='daily'||c.template.id==='D05'||c.template.id==='D04'&&i===0)
  const act=(verb:Parameters<typeof action>[3],minutes?:number)=>void update(live=>action(live,c.id,i,verb,Date.now(),minutes))
  const complete=(verb:'complete'|'already')=>{
    if(next?.wait){
      const minutes=delay?Number(delay):resource?s.settings.minutes[resource]:undefined
      if(!minutes||!Number.isFinite(minutes)||minutes<1||minutes>14400){
        act(verb,minutes)
        return
      }
      if(!confirm('设备已实际启动，且你方便回来处理下一步吗？'))return
      act(verb,minutes)
      return
    }
    act(verb)
  }
  const edit=(change:(chain:ChainInstance)=>void)=>void update(state=>{
    const live=state.chains.find(item=>item.id===c.id)
    if(live&&open(live)&&activeIndex(live)===i)change(live)
  })
  return <article className="panel stage" data-chain={c.template.id} data-step={def.id}>
    <div className="eyebrow">{c.scope} · {stageStatus[step.status]}{c.extra?' · 额外执行':''}{isCritical(c)?' · 优先续接':''}</div>
    <h3>{c.template.name}</h3>
    <p className="stage-label">{def.label}</p>
    {!def.wait&&<div className="stage-timing">
      <span className="muted">{estimate.minutes?'预计 '+formatMinutes(estimate.minutes):'顺手处理'} · {estimate.source}</span>
      {canWork&&safetyConfirmed&&canRecommend(s,c)&&<StageTimer timer={s.timer} drafts={s.timerDrafts} update={update} canResume={target=>timerCanResume(s,target)} target={{
        chainId:c.id,stepId:def.id,durationKey:estimate.durationKey,title:c.template.name+' · '+def.label,
      }}/>}
    </div>}
    {c.template.id==='D04'&&i===0&&<p>{bins.join('、')}，以及食物垃圾。</p>}
    {c.template.id==='D04'&&<label className="check"><input type="checkbox" checked={s.urgentTrash} onChange={event=>{
      const checked=event.currentTarget.checked
      void update(x=>{x.urgentTrash=checked})
    }}/> 有易腐或有异味垃圾</label>}
    {c.template.id==='L02'&&i<=2&&step.status!=='running'&&<label className="check"><input type="checkbox" checked={!!c.fallbackBed} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>configureBed(live,checked))
    }}/> 无备用床品</label>}
    {c.template.id==='L02'&&i===2&&<label className="check"><input type="checkbox" checked={!!c.bedConfirmed} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>{live.bedConfirmed=checked})
    }}/>{c.fallbackBed?'我确认有时间在睡前洗烘并铺回':'我已备好干净床品'}</label>}
    {c.fallbackBed&&<p className="muted">铺回会排在确认床品干燥之后。</p>}
    {c.template.id==='L01'&&def.id==='4'&&<label className="check"><input type="checkbox" checked={!!c.air} onChange={event=>{
      const checked=event.currentTarget.checked
      edit(live=>{
        live.air=checked
        live.template.steps[4].label=checked?'将湿衣物展开晾晒':'转入烘干机并启动'
        live.template.steps[5].label=checked?'确认晾干':'等待/确认干燥'
        live.template.steps[9].label=checked?'收衣架、洗衣用品归位':'清理烘干机滤网、洗衣用品归位'
      })
    }}/> 这批衣物需要晾干</label>}
    {c.template.id==='F01'&&<><p className="muted">本轮已覆盖 {c.covered.join('、')||'暂无'}</p>{i===0&&step.status==='ready'?<details><summary>选择本次清扫范围</summary>
      {c.target.filter(r=>!c.covered.includes(r)).map(r=><label className="check" key={r}><input type="checkbox" checked={c.batch.includes(r)} disabled={c.batch.length===1&&c.batch.includes(r)} onChange={event=>{
        const checked=event.currentTarget.checked
        edit(live=>{
          if(checked)live.batch=[...new Set([...live.batch,r])]
          else if(live.batch.length>1)live.batch=live.batch.filter(x=>x!==r)
        })
      }}/>{r}</label>)}</details>:<p className="muted">本次清扫 {c.batch.join('、')}</p>}</>}
    {next?.wait&&<label className="field">设备预计运行（分钟）<input type="number" inputMode="numeric" min="1" max="14400" placeholder={String(resource?s.settings.minutes[resource]??'按实际填写':'按实际填写')} value={delay} onChange={e=>setDelay(e.currentTarget.value)}/></label>}
    {step.expectedEndAt!==undefined&&<p className="muted">{now>=step.expectedEndAt?'预计时间已到，请检查设备':`约剩 ${Math.ceil((step.expectedEndAt-now)/60000)} 分钟`} · {localTime(step.expectedEndAt)}</p>}
    <div className="actions">
      {(canWork||def.wait)&&<button className="primary" disabled={!safetyConfirmed} onClick={()=>complete('complete')}>{def.wait?'确认实际结束':'完成这一步'}</button>}
      {canMarkNone&&<button onClick={()=>act('none')}>无需处理</button>}
      {c.template.id==='D03'&&step.status==='ready'&&(i===1||i===2)&&<button onClick={()=>act('condition')}>{i===1?'饭碗无需清洗':'猫粮够了'}</button>}
    </div>
    <details><summary>完整家务链</summary>
      <ol>{c.template.steps.map((d,n)=><li key={d.id}>{d.label} · {stageStatus[c.steps[n].status]}{n===i&&canWork&&!next?.wait&&<button onClick={()=>complete('already')}>这步已做</button>}</li>)}</ol>
      <p>{c.template.instructions}</p>
      {!compact&&c.template.category!=='daily'&&!isCritical(c)&&!def.wait&&<button onClick={()=>{
        if(confirm('退出这条家务？已经完成的步骤会保留在历史中。'))act('cancel')
      }}>退出这条家务</button>}
    </details>
  </article>
}

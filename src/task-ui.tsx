import {useState,type FormEvent,type ReactNode} from 'react'
import {customTemplate,robotRooms,rooms,type Machine,type TaskTemplate} from './catalog.ts'
import {chainDuration,durationInfo,enabled,frequency,open,previewChain,refreshUnstartedRobot,reportUrgent,resetTask,saveTask,type AppState,type ChainInstance} from './engine.ts'
import {formatMinutes,localTime,stageStatus} from './stage.tsx'
import type {Update} from './main.tsx'
import type {TimerRecord} from './timer.ts'
import {TaskEditor} from './task-editor.tsx'
import {Sheet} from './navigation.tsx'
import type {LaborRecord} from './labor.ts'
import {laborDuration,laborMilliseconds} from './labor-history.ts'
import {taskAliases} from './catalog-v3.ts'

export const singleAreaTaskIds=new Set(['F02','F03','M07','M08','M09','M10','M11'])

const machines:Record<Machine,string>={washer:'洗衣机',dryer:'烘干机',air:'自然晾干',robot:'扫拖机器人'}
export function TaskList({items,onSelect}:{items:TaskTemplate[];onSelect:(task:TaskTemplate)=>void}){
  return <div className="task-list">{items.map(t=><button type="button" className="task-row" key={t.id} onClick={()=>onSelect(t)}>
    <span>{t.name}</span><small>{t.room}</small>
  </button>)}</div>
}
export function HistoryList({chains,timings=[],labor=[]}:{chains:ChainInstance[];timings?:TimerRecord[];labor?:LaborRecord[]}){
  return <div className="list">{chains.map(c=>{
    const chainLabor=labor.filter(item=>item.chainId===c.id)
    const totalBatchMs=(batch:{steps:{ms:number}[]})=>batch.steps.reduce((sum,step)=>sum+step.ms,0)
    return <details key={c.id}><summary>
      {c.template.name}<small>{localTime(c.done??c.skippedAt??c.created)} · {c.extra?'额外执行 · ':''}{c.skipped?'无需处理':c.cancelled?'已退出':'完成'}</small>
    </summary>
      {c.batches?.map(batch=>{const ms=totalBatchMs(batch);return <p key={batch.rooms.join('、')}>已扫拖 {batch.rooms.join('、')}{ms>0?' · 实际 '+formatMinutes(ms/60000):''}</p>})}
      {chainLabor.map(record=><div className="spread target" key={record.id}>
        <span>{record.stageIds.length?record.stageIds.map(id=>c.template.steps.find(step=>step.id===id)?.label).filter(Boolean).join('、')||record.title:record.title}</span>
        <small>{laborDuration(laborMilliseconds(record))}</small>
      </div>)}
      {timings.filter(item=>item.target.chainId===c.id).map(item=><div className="spread target" key={item.id}>
        <span>{item.target.title}</span><small>实测 {formatMinutes(item.minutes)}</small>
      </div>)}
      {!chainLabor.length&&c.steps.map((step,i)=>step.status==='completed'&&!c.template.steps[i].wait&&
        <div className="spread target" key={c.template.steps[i].id}><span>{c.template.steps[i].label}</span><small>{step.sample!==undefined?formatMinutes(step.sample):'未记录耗时'}</small></div>)}
    </details>})}</div>
}
export function taskHistory(s:AppState,filter:(chain:ChainInstance)=>boolean=()=>true){
  return s.chains.filter(c=>!open(c)&&(c.done!==undefined||c.skipped||c.cancelled&&c.startedAt)&&filter(c)).slice().reverse()
}
export function TaskDetail({s,t,chain,scope,update,onStart,onBack,extraAvailable,startAllowed,onExtra,stage,onContinue,onScope}:{
  s:AppState;t:TaskTemplate;chain?:ChainInstance;scope?:string;update:Update;onStart:()=>void;onBack:()=>void;
  extraAvailable:boolean;startAllowed:boolean;onExtra:()=>void;stage?:ReactNode;onContinue:()=>void;onScope:(room:string|undefined)=>void;
}){
  const [editing,setEditing]=useState(false)
  const draft=previewChain(s,t,scope??t.room)
  const model=chain??draft
  const sameTask=(id:string|undefined)=>!!id&&(id===t.id||taskAliases[id]===t.id)
  const usage=taskHistory(s,c=>sameTask(c.template.id))
  const labor=s.laborRecords.filter(item=>sameTask(item.templateId)).slice().reverse()
  const recent=s.events.findLast(e=>sameTask(e.template))
  const resources=[...new Set([...t.resources,...(t.id==='L01' ? ['air' as const] : [])])]
  const needsArea=!chain&&singleAreaTaskIds.has(t.id)&&t.room==='全屋'
  const validArea=!needsArea||!!scope&&s.settings.rooms[scope]?.active
  const taskOn=!s.settings.disabled.includes(t.id)
  const timerInScope=chain&&(s.timer?.target.chainId===chain.id||s.labor?.chainId===chain.id)
  return <>
    <button className="room-back" onClick={onBack}>返回</button>
    <div className="task-heading">
      <div className="spread"><h1>{t.name}</h1><button className="btn-tinted" onClick={()=>setEditing(true)}>编辑</button></div>
      <p className="muted">{scope??chain?.scope??t.room}{chain?.extra?' · 额外执行':''}</p>
    </div>
    {editing&&<TaskEditor task={{...t,interval:frequency(s,t)}} isOverridden={Object.hasOwn(s.settings.overrides,t.id)}
      locked={t.steps.some((step,i)=>!step.wait&&s.durationLocks[durationInfo(s,draft,i).durationKey])}
      baselineAt={i=>durationInfo(s,draft,i).minutes} onClose={()=>setEditing(false)}
      onSave={async (edited,lock,inputs)=>{
        let saved=false
        await update(state=>{
          saveTask(state,edited)
          const preview=previewChain(state,edited)
          edited.steps.forEach((step,i)=>{
            if(step.wait)return
            const {durationKey:key}=durationInfo(state,preview,i)
            if(lock){
              state.durations[key]=inputs[step.id].minutes
              state.durationLocks[key]=true
            }else{
              delete state.durationLocks[key]
              if(inputs[step.id].changed)delete state.durations[key]
            }
          })
          saved=true
        })
        return saved
      }}
      onReset={async ()=>{
        let reset=false
        await update(state=>{resetTask(state,t.id);reset=true})
        return reset
      }}/>}
    <section className="panel">
      <div className="spread"><strong>预计动手 {formatMinutes(chainDuration(s,model))}</strong></div>
      {chain&&<p>剩余动手 {formatMinutes(chainDuration(s,model,true))}</p>}
      <p>最近完成 {recent?localTime(recent.at):'暂无记录'}</p>
      {needsArea&&<label className="field">本次执行区域<select value={scope??''} onChange={e=>onScope(e.currentTarget.value||undefined)}>
        <option value="">选择一个区域</option>{Object.keys(rooms).filter(r=>s.settings.rooms[r].active).map(r=><option key={r}>{r}</option>)}
      </select></label>}
      {!chain&&enabled(s,t)&&startAllowed&&<div className="actions"><button className="primary" disabled={!validArea} onClick={onStart}>开始家务</button></div>}
      {chain&&!stage&&<div className="actions">
        {chain.startedAt?<button className="primary" onClick={onContinue}>继续家务</button>:
          <button className="primary" onClick={onStart}>开始家务</button>}
      </div>}
      {!chain&&enabled(s,t)&&extraAvailable&&<div className="actions"><button className="btn-tinted" onClick={onExtra}>额外做一次</button></div>}
      {!chain&&enabled(s,t)&&!startAllowed&&!extraAvailable&&<p className="stage-note">当前周期已处理。</p>}
      {!enabled(s,t)&&!chain&&<p className="stage-note">这项家务当前已停用。</p>}
      {timerInScope&&!stage&&<p className="stage-note">可在上方计时条查看本次计时。</p>}
    </section>
    {stage&&<div id="current-task-stage">{stage}</div>}
    <details className="card-accordion"><summary>流程和耗时来源</summary>
      <div className="accordion-body">
        <ol>{model.template.steps.map((step,i)=>{
          const time=durationInfo(s,model,i)
          return <li key={step.id}>{step.label} <small>{time.source==='设备等待'?'设备等待':formatMinutes(time.minutes)+' · '+time.source}
            {chain?' · '+stageStatus[chain.steps[i].status]:''}</small></li>
        })}</ol>
        <p className="muted">{t.instructions}</p>
      </div>
    </details>
    <details className="card-accordion"><summary>执行频率和启用状态</summary>
      <div className="accordion-body">
        <label className="check"><input type="checkbox" checked={taskOn} onChange={event=>{
          const active=event.currentTarget.checked
          void update(state=>{state.settings.disabled=active?state.settings.disabled.filter(id=>id!==t.id):[...new Set([...state.settings.disabled,t.id])]})
        }}/> 启用这项家务</label>
        {t.category==='daily'?<p className="muted">{t.frequency}</p>:<label className="field">{t.category==='weekly'?'每周次数':'间隔天数（0 为按需）'}
          <input key={frequency(s,t)} type="number" inputMode="numeric" min={t.category==='optional'?0:1} max={t.category==='weekly'?7:3650} defaultValue={frequency(s,t)} onBlur={event=>{
            const field=event.currentTarget
            const count=field.valueAsNumber
            const current=frequency(s,t)
            if(!Number.isInteger(count)||count<(t.category==='optional'?0:1)||count>(t.category==='weekly'?7:3650)){
              field.value=String(current)
            }else if(count!==current)void update(state=>{state.settings.frequency[t.id]=count})
          }}/></label>}
        {enabled(s,t)&&startAllowed&&<div className="actions"><button className="btn-tinted" onClick={()=>void update(state=>{reportUrgent(state,t,Date.now())})}>
          {s.urgent.includes(t.id)?'取消优先提醒':'报告现在需要处理'}
        </button></div>}
      </div>
    </details>
    {(resources.length>0||t.id==='F01')&&<details className="card-accordion"><summary>设备设置</summary>
      <div className="accordion-body">
        {resources.map(resource=><label className="field" key={resource}>{machines[resource]}预计运行（分钟）
          <input key={s.settings.minutes[resource]} type="number" min="1" max="14400" inputMode="numeric" defaultValue={s.settings.minutes[resource]??''} onBlur={event=>{
            const field=event.currentTarget
            const value=field.valueAsNumber
            if(field.value===''){void update(state=>{delete state.settings.minutes[resource]});return}
            if(!Number.isFinite(value)||value<1||value>14400){field.value=String(s.settings.minutes[resource]??'');return}
            if(value!==s.settings.minutes[resource])void update(state=>{state.settings.minutes[resource]=value})
          }}/></label>)}
        {t.id==='F01'&&<><h3>机器人可达范围</h3>
          <p className="muted">进行中的清扫轮次保留原范围。新轮次使用这里的范围。</p>
          {robotRooms.map(r=><label className="check" key={r}><input type="checkbox" checked={s.settings.robot.includes(r)} onChange={event=>{
            const checked=event.currentTarget.checked
            void update(state=>{
              const before=state.settings.robot.includes(r)
              if(before===checked)return
              state.settings.robot=checked?[...state.settings.robot,r]:state.settings.robot.filter(a=>a!==r)
              refreshUnstartedRobot(state)
            })
          }}/>{r}</label>)}</>}
      </div>
    </details>}
    {!!labor.length&&<details className="card-accordion"><summary>历次主动劳动</summary><div className="accordion-body">{labor.map(record=>
      <div className="spread target" key={record.id}>
        <span>{localTime(record.startedAt)} · {record.completed?'完整完成':'本次劳动'}</span><small>{laborDuration(laborMilliseconds(record))}</small>
      </div>)}</div></details>}
    <section className="section"><h2>相关历史</h2>{usage.length?<HistoryList chains={usage} timings={s.timerRecords} labor={s.laborRecords}/>:<p className="empty-card">暂无记录。</p>}</section>
  </>
}

export function CustomTaskForm({onCreate,onCancel}:{onCreate:(task:TaskTemplate)=>Promise<boolean>;onCancel:()=>void}){
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const data=new FormData(event.currentTarget)
    const name=String(data.get('name')).trim()
    const steps=String(data.get('steps')).split(/\r?\n/).map(step=>step.trim()).filter(Boolean)
    if(!name||!steps.length){setError('请填写有效的家务名称和至少一个阶段。');return}
    setError('')
    const result=customTemplate('X'+crypto.randomUUID(),name,'按需',steps.join('→'))
    result.room=String(data.get('room'))
    setSaving(true)
    try{await onCreate(result)}finally{setSaving(false)}
  }
  return <Sheet title="自定义家务" onClose={onCancel}><form className="custom-form" onSubmit={event=>void submit(event)}>
    <label className="field">名称<input name="name" required maxLength={60}/></label>
    <label className="field">房间<select name="room">{Object.keys(rooms).map(r=><option key={r}>{r}</option>)}</select></label>
    <label className="field">阶段，每行一步<textarea name="steps" rows={4} required maxLength={500}/></label>
    {error&&<p className="notice" role="alert">{error}</p>}
    <div className="actions"><button className="primary" disabled={saving}>添加家务</button><button type="button" onClick={onCancel}>取消</button></div>
  </form></Sheet>
}

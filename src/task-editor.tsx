import {useState,type FormEvent} from 'react'
import {rooms,type StepTemplate,type TaskTemplate} from './catalog.ts'
import {Sheet} from './navigation.tsx'

export type DurationEdit = {minutes:number;changed:boolean}
type StageDraft = {id:string;label:string;minutes:string;hints:string}
const modes:Record<TaskTemplate['category'],string>={
  daily:'每日',weekly:'每周目标',rolling:'每隔若干天',optional:'可选维护',
}
export function TaskEditor({task,onSave,onReset,onClose,isOverridden,locked,baselineAt}:{
  task:TaskTemplate;onSave:(task:TaskTemplate,lock:boolean,durations:Record<string,DurationEdit>)=>Promise<boolean>;onReset:()=>Promise<boolean>;
  onClose:()=>void;isOverridden:boolean;locked:boolean;baselineAt:(index:number)=>number;
}){
  const protectedFlow=['D04','D05','D06'].includes(task.id)||task.steps.some(step=>step.wait||step.machine||step.safety||step.operation||step.guard)
  const [stages,setStages]=useState<StageDraft[]>(task.steps.map((step,i)=>({id:step.id,label:step.label,minutes:String(baselineAt(i)),hints:(step.hints??[]).join("\n")})))
  const [message,setMessage]=useState('')
  const [saving,setSaving]=useState(false)
  function patch(i:number,change:Partial<StageDraft>){
    setStages(previous=>previous.map((row,index)=>index===i?{...row,...change}:row))
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const data=new FormData(event.currentTarget)
    const name=String(data.get('name')).trim()
    const descriptions=String(data.get('tips')).trim()
    const category=data.get('mode') as TaskTemplate['category']
    const interval=Number(data.get('interval'))
    const room=String(data.get('room'))
    if(!name||!descriptions||!Object.hasOwn(modes,category)||!Number.isInteger(interval)||interval<0||interval>3650||
      (category==='weekly'&&(interval<1||interval>7))||(category==='rolling'&&interval<1)||
      !stages.length||stages.some(row=>!row.label.trim()||row.minutes.trim()===''||!Number.isFinite(Number(row.minutes))||Number(row.minutes)<0||Number(row.minutes)>1440)){
      setMessage('请检查名称、执行周期和阶段时长。每周目标为 1–7 次，间隔计划至少 1 天。')
      return
    }
    const inputs:Record<string,DurationEdit>={}
    const steps=stages.map((row,i):StepTemplate=>{
      const source=task.steps.findIndex(step=>step.id===row.id)
      const original=task.steps[source]
      const entered=original?.wait?0:Number(row.minutes)
      const changed=source<0||entered!==baselineAt(source)
      inputs[row.id]={minutes:entered,changed}
      const minutes=changed?entered:original.minutes
      const draft=original??{id:row.id,depends:i?[stages[i-1].id]:[],minutes,label:row.label,
        scalable:false,interruptible:true,safety:false,energy:0,decision:0}
      return {...draft,label:row.label.trim(),minutes,hints:row.hints.split(/\r?\n/).map(line=>line.trim()).filter(Boolean),baseline:changed?undefined:original?.baseline,
        depends:protectedFlow?draft.depends:i?[stages[i-1].id]:[]}
    })
    const cycle=category==='daily'?1:interval
    const edited:TaskTemplate={...task,name,room,instructions:descriptions,category,interval:cycle,steps,
      frequency:category==='daily'?'每日':category==='weekly'?`每周 ${interval} 次`:cycle?`每 ${cycle} 天`:'按需'}
    setSaving(true)
    try{
      if(await onSave(edited,data.get('locked')==='on',inputs))onClose()
      else setMessage(task.id==='L01'?'日常洗衣按实际衣量触发。可以修改检查间隔，但请保留可选调度。':'无法保存这项改动，请检查周期和受保护的执行阶段。')
    }finally{setSaving(false)}
  }
  return <Sheet title="编辑家务" onClose={onClose}><form className="task-editor" onSubmit={event=>void submit(event)}>
    <label className="field">名称<input name="name" required maxLength={60} defaultValue={task.name}/></label>
    <label className="field">房间<select name="room" defaultValue={task.room}>
      {Array.from(new Set(['全屋',...Object.keys(rooms),task.room])).map(r=><option key={r}>{r}</option>)}
    </select></label>
    <label className="field">操作提示<textarea name="tips" rows={3} required maxLength={1500} defaultValue={task.instructions}/></label>
    <label className="field">调度类型<select name="mode" defaultValue={task.category}>
      {Object.entries(modes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
    <label className="field">周期（每周次数或间隔天数）<input name="interval" type="number" inputMode="numeric" min="0" max="3650" defaultValue={task.interval}/></label>
    <label className="check"><input type="checkbox" name="locked" defaultChecked={locked}/> 锁定耗时，不自动校准</label>
    <h3>执行阶段</h3>
    {protectedFlow&&<p>内置流程保留设备、安全和共享操作所需的阶段。可以调整阶段文字和主动耗时。</p>}
    {stages.map((row,i)=>{
      const waits=task.steps.find(step=>step.id===row.id)?.wait
      return <fieldset key={row.id}><legend>{i+1}. {waits?'设备等待':'主动劳动'}</legend>
        <label className="field">阶段名称<input required value={row.label} onChange={e=>patch(i,{label:e.currentTarget.value})}/></label>
        <label className="field">动作提示<textarea rows={2} maxLength={600} value={row.hints} onChange={e=>patch(i,{hints:e.currentTarget.value})}/></label>
        {!waits&&<label className="field">预计分钟<input type="number" min="0" max="1440" step="any" inputMode="decimal" value={row.minutes} onChange={e=>patch(i,{minutes:e.currentTarget.value})}/></label>}
        {!protectedFlow&&stages.length>1&&<button type="button" onClick={()=>setStages(rows=>rows.filter(item=>item.id!==row.id))}>移除阶段</button>}
      </fieldset>
    })}
    {!protectedFlow&&<button type="button" onClick={()=>setStages(rows=>[...rows,{id:crypto.randomUUID(),label:'',minutes:'5',hints:''}])}>添加阶段</button>}
    {message&&<p role="alert">{message}</p>}
    <div className="actions">
      <button type="submit" className="primary" disabled={saving}>保存</button>
      {isOverridden&&<button type="button" disabled={saving} onClick={()=>void onReset().then(ok=>{if(ok)onClose()})}>恢复默认流程</button>}
    </div>
  </form></Sheet>
}

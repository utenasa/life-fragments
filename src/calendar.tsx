import {useEffect,useMemo,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {rooms} from './catalog.ts'
import {weekPreview,type AppState} from './engine.ts'
import type {LaborRecord} from './labor.ts'
import type {Update} from './main.tsx'
import {dateKey} from './model.ts'
import {
  bounds,calDays,categoryName,dateAt,daysBetween,firstWeekDay,laborDuration,laborMilliseconds,laborParts,laborTotals,moveDate,moveMonth,recordCategory,
  type LaborDayPart,
} from './labor-history.ts'
import './calendar.css'

type View='month'|'week'|'day'|'stats'
type Range='day'|'week'|'month'|'year'
type DayRecord={record:LaborRecord;parts:LaborDayPart[];ms:number}
const controls: {key:View;title:string}[]=[{key:'month',title:'月'},{key:'week',title:'周'},{key:'day',title:'日'},{key:'stats',title:'统计'}]
const ranges: {key:Range;title:string}[]=[{key:'day',title:'日'},{key:'week',title:'周'},{key:'month',title:'月'},{key:'year',title:'年'}]
const weekdays=['一','二','三','四','五','六','日']
const cleanTime=(at:number)=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const inputTime=(at:number)=>{const d=new Date(at);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
const friendlyDay=(day:string)=>dateAt(day,12).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})
const clockMinutes=(at:number)=>new Date(at).getHours()*60+new Date(at).getMinutes()
const recordTone=(record:LaborRecord)=>{
  const family=recordCategory(record)
  if(family==='宠物照料'||family==='垃圾处理')return 'basic'
  if(family==='衣物与床品'||family==='地面清洁'||family==='卫生间清洁')return 'cycle'
  return record.source==='legacy'?'neutral':'optional'
}
const shortTotal=(ms:number)=>ms>=3_600_000?Math.round(ms/360_000)/10+' 小时':ms>=60_000?Math.floor(ms/60_000)+' 分':ms>0?'＜1 分':''
const sourceLabel=(record:LaborRecord)=>record.source==='legacy'?'旧版记录':record.source==='manual'?'手动补录':record.adjustedMs!==undefined?'计时 · 已修正':'实时计时'

function Segmented<K extends string>({label,value,items,onChange}:{
  label:string;value:K;items:{key:K;title:string}[];onChange:(key:K)=>void
}){
  return <div role="group" aria-label={label} className="segmented">
    {items.map(item=><button type="button" aria-pressed={value===item.key} key={item.key} onClick={()=>onChange(item.key)}>{item.title}</button>)}
  </div>
}
function DayGrid({mode,day,today,totals,onDay}:{
  mode:'month'|'week';day:string;today:string;totals:Record<string,number>;onDay:(day:string)=>void
}){
  const month=day.slice(0,7)
  const from=firstWeekDay(mode==='month'?month+'-01':day)
  return <section className="cal-grid" aria-label={mode==='month'?'月历':'周历'}>
    {weekdays.map(label=><span className="cal-weekday" key={label}>{label}</span>)}
    {Array.from({length:mode==='month'?42:7},(_,i)=>moveDate(from,i)).map(key=><button type="button" key={key}
      className={'cal-date'+(mode==='month'&&!key.startsWith(month)?' outside':'')+(key===today?' today':'')+(key>today?' future':'')}
      aria-label={friendlyDay(key)+(totals[key]?'，劳动 '+laborDuration(totals[key]):'')}
      aria-current={key===today?'date':undefined} aria-pressed={day===key} onClick={()=>onDay(key)}>
      <span>{Number(key.slice(8))}</span>
      {totals[key]>0&&<small>{shortTotal(totals[key])}</small>}
    </button>)}
  </section>
}
function WorkRows({items,onEdit}:{items:DayRecord[];onEdit:(record:LaborRecord)=>void}){
  return <div className="cal-rows">{items.map(({record,parts,ms})=>{
    const timed=parts.filter(part=>part.start!==undefined&&part.end!==undefined)
    const first=timed[0]?.start, last=timed.at(-1)?.end
    return <button type="button" className="cal-log-row" key={record.id} onClick={()=>onEdit(record)}>
      <span className="cal-record-dot" data-tone={recordTone(record)}/>
      <span className="cal-row-label">
        <strong>{record.title}</strong>
        <small>{record.room} · {recordCategory(record)} · {sourceLabel(record)}</small>
        <small>{first!==undefined&&last!==undefined?cleanTime(first)+' – '+cleanTime(last):'未记录准确时段'} · {record.completed?'完成':record.stageIds.length?record.stageIds.length+' 个阶段已处理':'本次劳动'}</small>
      </span>
      <span className="cal-row-duration">{laborDuration(ms)}</span>
    </button>
  })}</div>
}
function Timeline({items,day,onEdit}:{items:DayRecord[];day:string;onEdit:(record:LaborRecord)=>void}){
  const scroller=useRef<HTMLDivElement>(null)
  const blocks=items.flatMap(({record,parts})=>parts.flatMap((part,i)=>{
    if(part.start===undefined||part.end===undefined)return []
    const begin=clockMinutes(part.start)
    const finish=dateKey(new Date(part.end))===day?clockMinutes(part.end):1440
    return [{record,part,i,top:begin*.75,height:Math.max(44,(finish-begin)*.75)}]
  })).sort((a,b)=>a.top-b.top)
  const lanes:number[]=[]
  const positioned=blocks.map(block=>{
    const available=lanes.findIndex(end=>end<=block.top)
    const lane=available<0?lanes.length:available
    lanes[lane]=block.top+block.height
    return {...block,lane}
  })
  const firstTop=blocks[0]?.top??7*45
  useEffect(()=>{
    if(scroller.current)scroller.current.scrollTop=Math.max(0,firstTop-45)
  },[day,firstTop])
  return <div className="cal-timeline" ref={scroller} tabIndex={0} aria-label="当日劳动时间轴">
    <div className="cal-time-plane">
      {Array.from({length:24},(_,hour)=><div className="cal-hour" key={hour} style={{top:hour*45}}><span>{String(hour).padStart(2,'0')}:00</span></div>)}
      <div className="cal-time-blocks">{positioned.map(({record,part,i,lane,top,height})=>
        <button type="button" className="cal-time-block" data-tone={recordTone(record)} key={record.id+':'+i}
          style={{top:Math.min(top,1080-height),height,left:100*lane/lanes.length+'%',width:100/lanes.length+'%'}}
          onClick={()=>onEdit(record)}>
          <strong>{record.title}</strong><small>{cleanTime(part.start!)} · {laborDuration(part.ms)}</small>
        </button>)}</div>
    </div>
  </div>
}
function Stats({records,day,today,range}:{records:LaborRecord[];day:string;today:string;range:Range}){
  const [from,until]=bounds(day,range)
  const data=laborTotals(records,from,until)
  const daily=calDays(from,until)
  const bins=range==='year'?daily.filter(key=>key.endsWith('-01')).map((key,i)=>({
    key,label:String(i+1),value:daily.filter(d=>d.startsWith(key.slice(0,7))).reduce((total,d)=>total+(data.byDay[d]??0),0),
  })):daily.map(key=>({key,label:String(Number(key.slice(8))),value:data.byDay[key]??0}))
  const largest=Math.max(1,...bins.map(bin=>bin.value))
  const elapsed=Math.max(1,today<until&&today>=from?daysBetween(from,moveDate(today,1)):daysBetween(from,until))
  function rows(items:Map<string,number>,display:(value:string)=>string):ReactNode {
    if(!items.size)return <p>这个时段暂无劳动记录。</p>
    return [...items.entries()].sort((a,b)=>b[1]-a[1]).map(([key,value])=><div className="cal-breakdown" key={key}>
      <span>{display(key)}</span><strong>{laborDuration(value)}</strong>
    </div>)
  }
  return <>
    <section className="panel cal-stat-summary" aria-label="实际劳动统计">
      <div><small>累计劳动</small><strong>{laborDuration(data.total)}</strong></div>
      <div><small>日均劳动</small><strong>{laborDuration(data.total/elapsed)}</strong></div>
    </section>
    <section className="panel">
      <h2>{range==='year'?'每月劳动':'每日劳动'}</h2>
      <div className="cal-chart" aria-label="实际劳动柱状图" style={{gridTemplateColumns:'repeat('+bins.length+', minmax(0, 1fr))'}}>
        {bins.map((bin,i)=><div className="cal-chart-column" key={bin.key} role="img" aria-label={bin.key+' '+laborDuration(bin.value)} title={bin.key+' '+laborDuration(bin.value)}>
          <span style={{height:bin.value?Math.max(2,100*bin.value/largest)+'%':0}}/>
          <small>{bins.length<16||i===0||i===bins.length-1||i%5===4&&i<bins.length-2?bin.label:''}</small>
        </div>)}
      </div>
    </section>
    <section className="panel"><h2>按家务类型</h2>{rows(data.byCategory,categoryName)}</section>
    <section className="panel"><h2>按房间</h2>{rows(data.byRoom,x=>x)}</section>
  </>
}

function RecordSheet({item,defaultDay,today,update,onClose}:{
  item?:LaborRecord;defaultDay:string;today:string;update:Update;onClose:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)
  const [confirmDelete,setConfirmDelete]=useState(false)
  const editableDetails=!item||item.source==='manual'&&!item.chainId
  const historyDate=item?dateKey(new Date(item.startedAt)):defaultDay>today?today:defaultDay
  const historyTime=item?inputTime(item.startedAt):defaultDay===today?inputTime(Math.max(dateAt(today).getTime(),Date.now()-30*60_000)):'12:00'
  const selectedCategory=item?recordCategory(item):'整理与家具'
  const categories=[...new Set(['整理与家具','宠物照料','垃圾处理','衣物与床品','地面清洁','卫生间清洁','厨房与冰箱','工具与维护',selectedCategory])]
  const initialMinutes=item?String(Math.round(laborMilliseconds(item)/60)/1000):''
  useEffect(()=>{
    if(dialog.current&&!dialog.current.open)dialog.current.showModal()
  },[])
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(saving)return
    const fields=new FormData(event.currentTarget)
    const rawMinutes=String(fields.get('minutes')??'').trim()
    const minutes=Number(rawMinutes)
    if(!rawMinutes||!Number.isFinite(minutes)||minutes<0||minutes>1440){setError('请输入 0 到 1440 之间的分钟数。');return}
    const adjustedMs=item&&initialMinutes===rawMinutes?laborMilliseconds(item):Math.round(minutes*60_000)
    const title=String(fields.get('name')??'').trim()
    const startedAt=editableDetails?new Date(String(fields.get('day'))+'T'+String(fields.get('time'))).getTime():item!.startedAt
    if(editableDetails&&(!title||!Number.isFinite(startedAt)||startedAt>Date.now()||startedAt+adjustedMs>Date.now()+59_999)){
      setError('请填写名称和已经发生的劳动时间。')
      return
    }
    const exclude=fields.get('exclude')==='on'
    const endedAt=startedAt+adjustedMs
    const manual={title,room:String(fields.get('room')),category:String(fields.get('category')),startedAt,endedAt,
      spans:endedAt>startedAt?[{start:startedAt,end:endedAt}]:[],adjustedMs,completed:fields.get('complete')==='on',excludeCalibration:true}
    setSaving(true)
    try{
      await update(state=>{
        if(item){
          const live=state.laborRecords.find(record=>record.id===item.id)
          if(!live)return
          if(editableDetails){
            Object.assign(live,manual)
            return
          }
          const changed=adjustedMs!==laborMilliseconds(live)
          if(changed)live.adjustedMs=adjustedMs
          live.excludeCalibration=exclude||changed
          return
        }
        state.laborRecords.push({id:crypto.randomUUID(),...manual,source:'manual',stageIds:[]})
      })
      onClose()
    }catch(e){setError(e instanceof Error?e.message:'暂时无法保存。')}
    finally{setSaving(false)}
  }
  async function deleteRecord(){
    if(!item||saving)return
    setSaving(true)
    try{
      await update(state=>{state.laborRecords=state.laborRecords.filter(record=>record.id!==item.id)})
      onClose()
    }catch(e){setError(e instanceof Error?e.message:'暂时无法删除。')}
    finally{setSaving(false)}
  }
  return <dialog className="app-sheet cal-edit" ref={dialog} aria-labelledby="cal-sheet-title" onCancel={event=>{event.preventDefault();onClose()}}>
    <div className="sheet-grabber" aria-hidden="true"/>
    <form onSubmit={event=>void save(event)}>
      <div className="spread sheet-title"><h2 id="cal-sheet-title">{item?'编辑劳动记录':'补录家务'}</h2><button type="button" className="quiet" onClick={onClose}>取消</button></div>
      {editableDetails?<>
        <label className="field">家务名称<input name="name" maxLength={80} autoComplete="off" defaultValue={item?.title} required/></label>
        <label className="field">房间<select name="room" defaultValue={item?.room}>{[...new Set(['全屋',...Object.keys(rooms),item?.room??'全屋'])].map(room=><option key={room}>{room}</option>)}</select></label>
        <label className="field">类型<select name="category" defaultValue={selectedCategory}>
          {categories.map(category=><option key={category}>{category}</option>)}</select></label>
        <label className="field">日期<input type="date" name="day" required max={today} defaultValue={historyDate}/></label>
        <label className="field">开始时间<input type="time" name="time" required defaultValue={historyTime}/></label>
      </>:<p>{item?.title} · {historyDate}</p>}
      <label className="field">实际耗时（分钟）<input name="minutes" type="number" inputMode="decimal" min="0" max="1440" step="any" defaultValue={initialMinutes} required/></label>
      {editableDetails?<label className="check"><input type="checkbox" name="complete" defaultChecked={item?.completed??true}/>本次家务已完成</label>:
        <label className="check"><input type="checkbox" name="exclude" defaultChecked={item?.excludeCalibration}/>不将本次计入自动估算</label>}
      <p className="muted">{item?'修改或删除劳动记录会更新统计。家务完成状态保持原样。修改时长的记录会先排除自动估算。':'补录只记实际劳动，不会改动家务链或周目标。'}</p>
      {error&&<p className="notice" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={saving}>保存记录</button>
        {item&&<button type="button" className="cal-delete" disabled={saving} onClick={()=>setConfirmDelete(true)}>删除劳动记录</button>}
      </div>
      {confirmDelete&&<div className="cal-delete-box"><p>删除这次劳动记录并从统计中移除？</p><div className="actions">
        <button type="button" onClick={()=>setConfirmDelete(false)}>保留</button>
        <button type="button" className="cal-delete" disabled={saving} onClick={()=>void deleteRecord()}>确认删除记录</button>
      </div></div>}
    </form>
  </dialog>
}

export function CalendarPage({s,update,now}:{s:AppState;update:Update;now:number}){
  const today=dateKey(new Date(now))
  const [day,setDay]=useState(today)
  const [view,setView]=useState<View>('month')
  const [range,setRange]=useState<Range>('week')
  const [editor,setEditor]=useState<'new'|LaborRecord>()
  const unit:Range=view==='stats'?range:view
  const [from,until]=bounds(day,unit)
  const startGrid=firstWeekDay(view==='month'?from:day)
  const daysForGrid=view==='month'?42:7
  const totals=useMemo(()=>laborTotals(s.laborRecords,startGrid,moveDate(startGrid,daysForGrid)).byDay,[s.laborRecords,startGrid,daysForGrid])
  const items=useMemo(()=>s.laborRecords.flatMap(record=>{
    const parts=laborParts(record,day,moveDate(day,1))
    return parts.length?[{record,parts,ms:parts.reduce((total,part)=>total+part.ms,0)}]:[]
  }).sort((a,b)=>(a.parts[0].start??a.record.startedAt)-(b.parts[0].start??b.record.startedAt)),[s.laborRecords,day])
  const future=day>today
  const estimates=useMemo(()=>future?weekPreview(s,firstWeekDay(day)).filter(item=>item.day===day):[],[day,future,s])
  const selectedTotal=items.reduce((total,item)=>total+item.ms,0)
  const title=unit==='month'?dateAt(day,12).toLocaleDateString('zh-CN',{year:'numeric',month:'long'}):
    unit==='year'?day.slice(0,4)+' 年':unit==='week'?from.slice(5)+' – '+moveDate(until,-1).slice(5):friendlyDay(day)
  function jump(delta:number){
    if(unit==='year')setDay(moveMonth(day,delta*12))
    else if(unit==='month')setDay(moveMonth(day,delta))
    else setDay(moveDate(day,delta*(unit==='week'?7:1)))
  }
  return <>
    <div className="spread"><h1>日历</h1><button className="quiet" type="button" onClick={()=>setEditor('new')}>补录</button></div>
    <Segmented label="日历视图" value={view} items={controls} onChange={setView}/>
    {view==='stats'&&<Segmented label="统计时段" value={range} items={ranges} onChange={setRange}/>}
    <div className="cal-toolbar">
      <button type="button" aria-label="前一时段" onClick={()=>jump(-1)}>‹</button>
      <strong aria-live="polite">{title}</strong>
      <button type="button" aria-label="后一时段" onClick={()=>jump(1)}>›</button>
      <button type="button" className="quiet" onClick={()=>setDay(today)}>回到今天</button>
    </div>
    {(view==='month'||view==='week')&&<DayGrid mode={view} day={day} today={today} totals={totals} onDay={setDay}/>}
    {view==='stats'?<Stats records={s.laborRecords} day={day} today={today} range={range}/>:<section className="section cal-day">
      <h2>{friendlyDay(day)}{future?' · 预计安排':' · 实际劳动 '+laborDuration(selectedTotal)}</h2>
      {future?estimates.length?<ul className="cal-estimates">{estimates.map((item,i)=><li key={item.template.id+i}>
        <span>{item.template.name}</span><small>预计 {laborDuration(item.minutes*60_000)}</small>
      </li>)}</ul>:<p>这一天暂无参考安排。</p>:<>
        {view==='day'&&items.some(item=>item.parts.some(part=>part.start!==undefined))&&<Timeline items={items} day={day} onEdit={setEditor}/>}
        {items.length?<WorkRows items={items} onEdit={setEditor}/>:<p>这一天没有劳动记录。</p>}
      </>}
    </section>}
    {editor&&<RecordSheet key={editor==='new'?'new':editor.id} item={editor==='new'?undefined:editor}
      defaultDay={day} today={today} update={update} onClose={()=>setEditor(undefined)}/>}
  </>
}

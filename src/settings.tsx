import {useState} from 'react'
import {areas,categories,features,levels,type Task} from './data.ts'
import type {State} from './model.ts'
import type {Commit} from './main.tsx'
const toggle=(items:string[],item:string)=>items.includes(item)?items.filter(x=>x!==item):[...items,item]
export function Settings({s,commit,cached,report,parse}:{s:State;commit:Commit;cached:boolean;report:(x:string)=>void;parse:(x:string)=>State}){
 const [roomName,setRoomName]=useState('')
 const [roomType,setRoomType]=useState(areas[0])
 const [query,setQuery]=useState('')
 const [edit,setEdit]=useState<Task>()
 const [backup,setBackup]=useState<State>()
 const set=(fields:Partial<State>)=>void commit(x=>({...x,...fields,onboard:false}))
 const newTask=()=>{const id=crypto.randomUUID();setEdit({id,family:id,name:'',area:'全屋',type:categories[0],level:0,minutes:2,standard:'',cycle:7,cooldown:1,needs:[],enabled:true,follow:false})}
 const exportData=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='生活碎片-'+s.today.day+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 return <><h1>设置</h1>
 <section className="panel"><h2>每日任务</h2><div className="fields">
 <label>目标件数<select value={s.count} onChange={e=>set({count:Number(e.target.value)})}>{[1,2,3].map(n=><option key={n} value={n}>{n} 件</option>)}</select></label>
 <label>工作量<select value={s.level} onChange={e=>set({level:Number(e.target.value)})}>{levels.map((l,i)=><option key={l} value={i}>{l}</option>)}</select></label>
 <label>外观<select value={s.theme} onChange={e=>set({theme:e.target.value})}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
 <label className="check"><input type="checkbox" checked={s.motion} onChange={e=>set({motion:e.target.checked})}/>显示动画</label>
 <label className="check"><input type="checkbox" checked={s.remind} onChange={e=>e.target.checked?set({remind:true}):set({remind:false,offers:[],reminders:[]})}/>应用内晾衣提醒</label></div>
 <p>到期提醒在打开应用时显示。iPhone 锁屏或关闭应用时，无法保证送达提醒。</p></section>
 <section className="panel"><h2>我的家</h2>
 {s.rooms.map(r=><div className="room-row" key={r.id}><input aria-label={r.name+'名称'} defaultValue={r.name} key={r.name} maxLength={30} onBlur={e=>{const name=e.target.value.trim();if(name&&name!==r.name)void commit(x=>({...x,onboard:false,rooms:x.rooms.map(y=>y.id===r.id?{...y,name}:y),today:x.today.active?.room.id===r.id?{...x.today,active:{...x.today.active,room:{...r,name}}}:x.today}));else e.target.value=r.name}}/><span>{r.type}</span><button onClick={()=>void commit(x=>({...x,rooms:x.rooms.filter(y=>y.id!==r.id),today:x.today.active?.room.id===r.id?{...x.today,active:null}:x.today,onboard:false}))}>移除</button></div>)}
 <form className="fields add-room" onSubmit={e=>{e.preventDefault();if(roomName.trim()){void commit(x=>({...x,onboard:false,rooms:[...x.rooms,{name:roomName.trim(),type:roomType,id:crypto.randomUUID()}]}));setRoomName('')}}}><label>房间类型<select value={roomType} onChange={e=>setRoomType(e.target.value)}>{areas.map(r=><option key={r}>{r}</option>)}</select></label><label>房间名称<input required maxLength={30} value={roomName} onChange={e=>setRoomName(e.target.value)}/></label><button>添加房间</button></form>
 <h3>家中有</h3><div className="checks">{features.map(f=><label className="check" key={f}><input type="checkbox" checked={s.features.includes(f)} onChange={()=>void commit(x=>({...x,onboard:false,features:toggle(x.features,f)}))}/>{f}</label>)}</div>
 <h3>排除以下家务</h3><div className="checks">{categories.map(c=><label className="check" key={c}><input type="checkbox" checked={s.excluded.includes(c)} onChange={()=>void commit(x=>({...x,onboard:false,excluded:toggle(x.excluded,c)}))}/>{c}</label>)}</div>
 {s.onboard&&<button onClick={()=>set({})}>完成配置</button>}</section>
 <section className="panel"><h2>任务库</h2><div className="actions"><button onClick={newTask}>新增任务</button></div>
 {edit&&<form className="fields editor" onSubmit={e=>{e.preventDefault();if(!edit.name.trim()||!edit.standard.trim())return;const task={...edit,name:edit.name.trim(),standard:edit.standard.trim()};void commit(x=>({...x,tasks:x.tasks.some(t=>t.id===task.id)?x.tasks.map(t=>t.id===task.id?task:t):[...x.tasks,task]})).then(()=>setEdit(undefined))}}>
 <label>名称<input required maxLength={60} value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>
 <label>完成标准<textarea required maxLength={300} value={edit.standard} onChange={e=>setEdit({...edit,standard:e.target.value})}/></label>
 <label>区域<select value={edit.area} onChange={e=>setEdit({...edit,area:e.target.value})}>{['全屋',...areas].map(a=><option key={a}>{a}</option>)}{s.rooms.map(r=><option key={r.id} value={r.id}>{r.name}（指定房间）</option>)}</select></label>
 <label>类型<select value={edit.type} onChange={e=>setEdit({...edit,type:e.target.value})}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
 <label>工作量<select value={edit.level} onChange={e=>setEdit({...edit,level:Number(e.target.value)})}>{levels.map((l,i)=><option value={i} key={l}>{l}</option>)}</select></label>
 {([['minutes','动手分钟',1],['cycle','推荐间隔天数',1],['cooldown','冷却天数',0]] as const).map(([key,label,min])=><label key={key}>{label}<input type="number" required min={min} max="1440" value={edit[key]} onChange={e=>setEdit({...edit,[key]:Number(e.target.value)})}/></label>)}
 <div className="checks">{features.map(f=><label className="check" key={f}><input type="checkbox" checked={edit.needs.includes(f)} onChange={()=>setEdit({...edit,needs:toggle(edit.needs,f)})}/>需要{f}</label>)}</div>
 <label className="check"><input type="checkbox" checked={edit.follow} onChange={e=>setEdit({...edit,follow:e.target.checked})}/>关联晾衣提醒</label>
 <div className="actions"><button className="primary">保存任务</button><button type="button" onClick={()=>setEdit(undefined)}>取消</button></div></form>}
 <details><summary>浏览与管理 {s.tasks.length} 项任务</summary><label className="search">搜索名称或类别<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
 {s.tasks.filter(t=>(t.name+t.type).includes(query.trim())).map(t=><div className="task-row" key={t.id}><div>{t.name}<small>{levels[t.level]} · {s.rooms.find(r=>r.id===t.area)?.name??t.area}</small></div><div className="actions"><button onClick={()=>{setEdit(t);requestAnimationFrame(()=>document.querySelector('.editor')?.scrollIntoView({block:'center'}))}}>编辑</button><button onClick={()=>void commit(x=>({...x,tasks:x.tasks.map(y=>y.id===t.id?{...y,enabled:!y.enabled}:y)}))}>{t.enabled?'禁用':'启用'}</button><button onClick={()=>{if(confirm('删除「'+t.name+'」的这个版本？')){void commit(x=>({...x,tasks:x.tasks.filter(y=>y.id!==t.id)}));if(edit?.id===t.id)setEdit(undefined)}}}>删除</button></div></div>)}</details></section>
 <section className="panel"><h2>数据与离线</h2><p>{cached?'离线资源已就绪。':'离线资源正在准备，首次请保持联网。'} 家务数据保存在当前设备。</p>
 <div className="actions"><button onClick={exportData}>导出 JSON</button><label className="file">选择备份<input type="file" accept=".json,application/json" onChange={async e=>{const input=e.currentTarget,file=input.files?.[0];if(file){try{setBackup(parse(await file.text()));report('')}catch{setBackup(undefined);report('无法读取备份，请选择有效的生活碎片 JSON 文件。')}input.value=''}}}/></label></div>
 {backup&&<div><p>备份中有 {backup.entries.length} 条家务记录。恢复将覆盖当前设备数据。</p><div className="actions"><button className="primary" onClick={()=>void commit(()=>backup).then(()=>setBackup(undefined))}>确认恢复</button><button onClick={()=>setBackup(undefined)}>取消</button></div></div>}</section></>
}

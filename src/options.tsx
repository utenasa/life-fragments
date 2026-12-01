import {useState} from 'react'
import type {Update} from './main.tsx'
import {baselines} from './catalog-data.ts'
import {customTemplate,robotRooms,rolling,weekly,type Machine} from './catalog.ts'
import {all,frequency,fresh,workloads,type AppState} from './engine.ts'
import {parseBackup} from './backup.ts'

const machines:Record<Machine,string>={washer:'洗衣机',dryer:'烘干机',air:'自然晾干',robot:'扫拖机器人'}
export function Options({s,update,cached}:{s:AppState;update:Update;cached:boolean}){
  const [edit,setEdit]=useState('D01')
  const tasks=all(s)
  const selected=tasks.find(t=>t.id===edit)!
  const totals=tasks.filter(t=>!s.settings.disabled.includes(t.id)&&s.settings.rooms[t.room]?.active!==false).flatMap(t=>{
    const count=t.category==='daily'?(t.id==='D05'?0:7):weekly[t.id]?frequency(s,t):rolling[t.id]?7/frequency(s,t):0
    if(!count)return []
    const minutes=t.steps.reduce((sum,step)=>sum+(s.settings.estimates[t.id+':'+step.id]??(step.baseline===undefined?step.minutes:
      s.settings.baseline[step.baseline]/t.steps.filter(other=>other.baseline===step.baseline).length)),0)
    return [{id:t.id,name:t.name,count,minutes}]
  })
  const sum=totals.reduce((total,t)=>total+t.count*t.minutes,0)
  const buffered=Math.ceil(sum*(1+s.settings.buffer))
  return <>
    <h1>设置</h1>
    <details className="panel" open><summary>周负荷计算器</summary>
      <p>常规工作量估算约 {Math.round(sum)} 分钟/周，加缓冲约 {buffered} 分钟/周。实际分配随进度变化。</p>
      <label>每周可投入分钟<input type="number" min="0" max="10080" value={s.settings.weeklyBudget} onChange={e=>{
        const n=e.target.valueAsNumber;if(n>=0&&n<=10080)void update(x=>{x.settings.weeklyBudget=n})
      }}/></label>
      {s.settings.weeklyBudget>0&&<p>{s.settings.weeklyBudget>=buffered?'预计余量 '+(s.settings.weeklyBudget-buffered):'预计缺口 '+(buffered-s.settings.weeklyBudget)} 分钟/周</p>}
      {totals.map(t=><div className="spread target" key={t.id}><span>{t.name}</span><span>{t.count.toFixed(t.count%1?1:0)} 次 · {Math.round(t.minutes*t.count)} 分钟</span></div>)}
    </details>
    <details className="panel"><summary>频率和任务启停</summary>
      {tasks.map(t=><div className="target" key={t.id}><label className="check"><input type="checkbox" checked={!s.settings.disabled.includes(t.id)} onChange={e=>void update(x=>{
        x.settings.disabled=e.target.checked?x.settings.disabled.filter(id=>id!==t.id):[...new Set([...x.settings.disabled,t.id])]
      })}/>{t.name}</label>
        {t.category==='daily'?<small>{t.frequency}</small>:<label>{t.category==='weekly'?'每周次数':'间隔天数（0 为手动）'} <input type="number" min={t.category==='optional'?0:1} max={t.category==='weekly'?7:3650} value={frequency(s,t)} onChange={e=>{
          const n=e.target.valueAsNumber;if(Number.isInteger(n)&&n>=(t.category==='optional'?0:1)&&n<=(t.category==='weekly'?7:3650))void update(x=>{x.settings.frequency[t.id]=n})
        }}/></label>}
      <button disabled={s.settings.disabled.includes(t.id)||s.settings.rooms[t.room]?.active===false} onClick={()=>void update(x=>{
        x.urgent=x.urgent.includes(t.id)?x.urgent.filter(id=>id!==t.id):[...x.urgent,t.id]
      })}>{s.urgent.includes(t.id)?'取消优先提醒':'报告现在需要处理'}</button>
      </div>)}
    </details>
    <details className="panel"><summary>个人基准和预测</summary>
      {baselines.map(([name,initial],i)=><label key={name}>{name} · 初始 {initial} 分钟<input type="number" min="0" max="1440" value={s.settings.baseline[i]} onChange={e=>{
        const n=e.target.valueAsNumber;if(n>=0&&n<=1440)void update(x=>{x.settings.baseline[i]=n})
      }}/></label>)}
      <label>调度缓冲（%）<input type="number" min="0" max="200" value={Math.round(s.settings.buffer*100)} onChange={e=>{
        const n=e.target.valueAsNumber;if(n>=0&&n<=200)void update(x=>{x.settings.buffer=n/100})
      }}/></label>
      {workloads.map((w,i)=><label key={w}>{w}倍数<input type="number" step=".1" min=".1" max="10" value={s.settings.factors[i]} onChange={e=>{
        const n=e.target.valueAsNumber;if(n>=.1&&n<=10)void update(x=>{x.settings.factors[i]=n})
      }}/></label>)}
      <label>校准单个阶段<select value={edit} onChange={e=>setEdit(e.target.value)}>{tasks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      {selected.steps.filter(t=>!t.wait).map(t=><label key={t.id}>{t.label}<input type="number" min="0" max="1440" step=".1" placeholder={String(Math.round(t.minutes*10)/10)} value={s.settings.estimates[edit+':'+t.id]??''} onChange={e=>{
        const n=e.target.valueAsNumber,key=edit+':'+t.id
        if(e.target.value==='')void update(x=>{delete x.settings.estimates[key]})
        else if(n>=0&&n<=1440)void update(x=>{x.settings.estimates[key]=n})
      }}/></label>)}
    </details>
    <details className="panel"><summary>设备与房间</summary>
      <p>按你实际使用的程序填写预计时间，也可以每次单独填写。</p>
      {(Object.entries(machines) as [Machine,string][]).map(([key,label])=><label key={key}>{label}（分钟）<input type="number" min="1" max="14400" value={s.settings.minutes[key]??''} onChange={e=>{
        const n=e.target.valueAsNumber
        if(e.target.value==='')void update(x=>{delete x.settings.minutes[key]})
        else if(n>=1&&n<=14400)void update(x=>{x.settings.minutes[key]=n})
      }}/></label>)}
      {Object.entries(s.settings.rooms).map(([r,state])=><label className="check" key={r}><input type="checkbox" checked={state.active} onChange={e=>void update(x=>{x.settings.rooms[r].active=e.target.checked})}/>{r}</label>)}
      <h3>机器人可达范围</h3>
      {[...robotRooms,'卫生间','杂物间'].map(r=><label className="check" key={r}><input type="checkbox" checked={s.settings.robot.includes(r)} onChange={e=>void update(x=>{
        x.settings.robot=e.target.checked?[...new Set([...x.settings.robot,r])]:x.settings.robot.filter(a=>a!==r)
        x.chains.filter(c=>c.template.id==='F01'&&!c.startedAt&&!c.done).forEach(c=>{c.cancelled=true})
      })}/>{r}</label>)}
    </details>
    <details className="panel"><summary>自定义家务</summary>
      <form onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget, data=new FormData(form)
        const name=String(data.get('name')).trim(),steps=String(data.get('steps')).split('\n').map(t=>t.trim()).filter(Boolean)
        if(!name||!steps.length)return
        const result=customTemplate('X'+crypto.randomUUID(),name,'按需',steps.join('→'))
        result.room=String(data.get('room'))
        void update(x=>{x.settings.custom.push(result)}).then(()=>form.reset())
      }}>
        <label>名称<input name="name" required maxLength={60}/></label>
        <label>房间<select name="room">{Object.keys(s.settings.rooms).map(r=><option key={r}>{r}</option>)}</select></label>
        <label>阶段，每行一步<textarea name="steps" rows={4} required maxLength={500}/></label>
        <button type="submit">添加家务</button>
      </form>
    </details>
    <details className="panel"><summary>外观和精力预算</summary>
      <label>外观<select value={s.settings.theme} onChange={e=>void update(x=>{x.settings.theme=e.target.value})}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
      <label>可投入分钟（0 为不限）<input type="number" min="0" max="1440" value={s.settings.budget} onChange={e=>{const n=e.target.valueAsNumber;if(n>=0&&n<=1440)void update(x=>{x.settings.budget=n})}}/></label>
      <label>精力<select value={s.settings.energy} onChange={e=>void update(x=>{x.settings.energy=Number(e.target.value)})}>{['低','一般','充足'].map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>
    </details>
    <details className="panel"><summary>数据与离线</summary>
      <p>{cached?'离线资源已就绪':'离线资源准备中'}。记录保存在当前设备的浏览器里。</p>
      <p>iPhone 用 Safari 打开 HTTPS 页面，点分享，再选“添加到主屏幕”。首次联网打开后，可用飞行模式验证离线。</p>
      <p>关掉应用后，建议用系统计时器提醒。回到一点点时可以确认设备是否真实结束。</p>
      <div className="actions">
        <button onClick={()=>{
          const url=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}))
          const link=document.createElement('a');link.href=url;link.download='一点点备份.json';link.click()
          setTimeout(()=>URL.revokeObjectURL(url),30000)
        }}>导出备份</button>
        <label className="file">恢复备份<input type="file" accept=".json,application/json" onChange={async e=>{
          const input=e.currentTarget,file=input.files?.[0]
          if(!file)return
          input.value=''
          const content=await file.text()
          try{const candidate=parseBackup(content);if(confirm('恢复会替换当前应用内的数据。确认恢复？'))void update(()=>candidate)}
          catch(error){alert(error instanceof Error?error.message:'备份格式无效')}
        }}/></label>
        <button onClick={()=>{if(confirm('清空本机的家务记录和设置？')&&confirm('此操作无法撤销，请确认已保存备份。'))void update(()=>fresh(),true)}}>清空数据</button>
      </div>
      {!!s.legacy.reminders.length&&<section><h3>升级前的晾衣提醒</h3>{s.legacy.reminders.map(r=><div className="spread" key={r.id}><span>{new Date(r.due).toLocaleString('zh-CN')} · {r.due<=Date.now()?'请确认衣物':'等待中'}</span><button onClick={()=>void update(x=>{x.legacy.reminders=x.legacy.reminders.filter(item=>item.id!==r.id)})}>已处理</button></div>)}</section>}
    </details>
    <details className="panel"><summary>清洁安全</summary><p>含氯清洁剂和酸性除垢剂要分开使用。猫用品清洁后冲净。蒸汽仅用于适用材质，设备维护按说明书操作。避免登高和擦窗外。</p></details>
  </>
}

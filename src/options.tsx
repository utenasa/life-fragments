import {useState} from 'react'
import type {Update} from './main.tsx'
import {fresh,type AppState} from './engine.ts'
import {parseBackup} from './backup.ts'
import {Sheet} from './navigation.tsx'

export function Options({s,update,cached}:{s:AppState;update:Update;cached:boolean}){
  const [budgetOpen,setBudgetOpen]=useState(false)
  return <>
    <h1>设置</h1>
    <section className="panel">
      <label className="field">主题<select value={s.settings.theme} onChange={event=>{
        const theme=event.currentTarget.value
        void update(state=>{state.settings.theme=theme})
      }}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
    </section>
    <section className="panel">
      <div className="spread"><div><h2>每周安排</h2><p>参考 {s.settings.budget.reduce((sum,value)=>sum+value,0)} 分钟分散到一周。</p></div>
        <button className="btn-tinted" onClick={()=>setBudgetOpen(true)}>调整</button></div>
    </section>
    {budgetOpen&&<Sheet title="每周劳动参考" onClose={()=>setBudgetOpen(false)}>
      <p>软性预算用于分散周期安排。必要照料和及时续接始终可用。</p>
      <form onSubmit={event=>{
        event.preventDefault()
        const data=new FormData(event.currentTarget)
        const budget=Array.from({length:7},(_,i)=>Number(data.get('day'+i)))
        if(budget.some(value=>!Number.isFinite(value)||value<0||value>1440))return
        void update(state=>{state.settings.budget=budget}).then(()=>setBudgetOpen(false))
      }}>
        {['周一','周二','周三','周四','周五','周六','周日'].map((label,i)=><label className="field" key={label}>{label}
          <input name={'day'+i} aria-label={label+'参考分钟'} type="number" inputMode="numeric" required min="0" max="1440" defaultValue={s.settings.budget[i]}/></label>)}
        <button className="primary">保存安排</button>
      </form>
    </Sheet>}
    <section className="panel">
      <h2>数据备份</h2>
      <p>记录保存在当前设备，换设备前可以导出备份。</p>
      <div className="actions">
        <button className="btn-tinted" onClick={()=>{
          const url=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}))
          const link=document.createElement('a')
          link.href=url
          link.download='一点点备份.json'
          link.click()
          setTimeout(()=>URL.revokeObjectURL(url),30000)
        }}>导出备份</button>
        <label className="file btn-tinted">恢复备份<input type="file" accept=".json,application/json" onChange={async event=>{
          const input=event.currentTarget
          const file=input.files?.[0]
          input.value=''
          if(!file)return
          try{
            const candidate=parseBackup(await file.text())
            if(confirm('恢复会替换当前设备的应用数据。确认恢复？'))await update(()=>candidate)
          }catch(error){alert(error instanceof Error?error.message:'备份格式无效')}
        }}/></label>
      </div>
    </section>
    <details className="card-accordion">
      <summary>关于一点点与安装</summary>
      <div className="accordion-body">
        <p>一点点第三版</p>
        <p>{cached?'离线资源已就绪':'离线资源准备中'}。</p>
        <p>在 iPhone Safari 打开应用，点分享，再选「添加到主屏幕」。首次联网加载完成后，可以用飞行模式检查离线使用。</p>
        <p>再次打开应用时，计时会按时间戳恢复。需要准时响铃时可以同时使用系统计时器。</p>
      </div>
    </details>
    <section className="panel">
      <h2>清空本机数据</h2>
      <p>会移除这台设备上的家务、计时和设置。需要保留时可先导出备份。</p>
      <div className="actions"><button className="btn-danger-soft" onClick={()=>{
        if(confirm('清空当前设备的一点点数据？')&&confirm('清空后只能从已导出的备份恢复。确认清空？'))void update(()=>fresh(),true)
      }}>清空数据</button></div>
    </section>
  </>
}

import type {Update} from './main.tsx'
import {fresh,type AppState} from './engine.ts'
import {parseBackup} from './backup.ts'

export function Options({s,update,cached}:{s:AppState;update:Update;cached:boolean}){
  return <>
    <h1>设置</h1>
    <section className="panel">
      <label className="field">主题<select value={s.settings.theme} onChange={event=>{
        const theme=event.currentTarget.value
        void update(state=>{state.settings.theme=theme})
      }}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
    </section>
    <section className="panel">
      <h2>数据备份</h2>
      <p>记录保存在当前设备，换设备前可以导出备份。</p>
      <div className="actions">
        <button onClick={()=>{
          const url=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}))
          const link=document.createElement('a')
          link.href=url
          link.download='一点点备份.json'
          link.click()
          setTimeout(()=>URL.revokeObjectURL(url),30000)
        }}>导出备份</button>
        <label className="file">恢复备份<input type="file" accept=".json,application/json" onChange={async event=>{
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
    <details className="panel">
      <summary>关于一点点与安装</summary>
      <p>{cached?'离线资源已就绪':'离线资源准备中'}。</p>
      <p>在 iPhone Safari 打开应用，点分享，再选「添加到主屏幕」。首次联网加载完成后，可以用飞行模式检查离线使用。</p>
      <p>再次打开应用时，计时会按时间戳恢复。需要准时响铃时可以同时使用系统计时器。</p>
    </details>
    <section className="panel">
      <h2>清空本机数据</h2>
      <p>会移除这台设备上的家务、计时和设置。需要保留时可先导出备份。</p>
      <button onClick={()=>{
        if(confirm('清空当前设备的一点点数据？')&&confirm('清空后只能从已导出的备份恢复。确认清空？'))void update(()=>fresh(),true)
      }}>清空数据</button>
    </section>
  </>
}

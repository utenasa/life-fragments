import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {areas,categories,features,levels} from './data.ts'
import {dateKey,draw,rollover,reconcile,log,whole,linkReminder,followTask,type State,type Entry} from './model.ts'
import {load,change,parseBackup} from './db.ts'
import {Settings} from './settings.tsx'
import './style.css'

function Art({garden=false,growth=3}:{garden?:boolean;growth?:number}){
 return <svg className={garden?'garden-art':'task-art'} viewBox="0 0 320 140" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
 <path d="M47 117h225" opacity=".35"/>
 {garden?Array.from({length:Math.min(growth,7)},(_,i)=>{
 const x=61+i*32,h=21+(growth+i*3)%34
 return <g key={i} transform={`translate(${x} 116)`}><path d={`M0 0Q-3 -17 1 -${h} M-1 -12Q-19 -12 -16 -28Q-4 -27 -1 -12 M0 -19Q16 -20 16 -34Q5 -34 0 -19`}/>{growth>i+4&&<circle cx="1" cy={-h-5} r="5" fill="var(--leaf)"/>}</g>
 }):<><path d="M87 116V34h115v82 M87 85h115 M87 50l115 28 M144 35v50 M210 116h41 M219 114l-7-27h36l-7 27 M231 86q-2-21 8-34 M229 78q-21-1-17-16q15 1 17 16 M233 72q18-2 17-15q-11 1-17 15 M112 116l11-23h36l11 23 M131 100h24 M51 70l17 25 M58 107l10-12 12 4 3 12"/><circle cx="167" cy="58" r="9" opacity=".6"/></>}
 </svg>
}
const tabs=['今日','花园','记录','设置']
const symbols=['◇','♧','▤','⚙']
function History({entries}:{entries:Entry[]}){
 const [selected,setSelected]=useState(dateKey())
 const [month,setMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1))
 const [area,setArea]=useState('')
 const today=new Date(), monday=new Date(today.getFullYear(),today.getMonth(),today.getDate()-(today.getDay()+6)%7)
 const monthKey=dateKey(month).slice(0,7)
 const filtered=entries.filter(e=>!area||e.room.name===area)
 const days=new Set(filtered.map(e=>e.day))
 const last=(kind:string)=>filtered.find(e=>e.task.type===kind)?.day
 return <><h1>家务记录</h1><div className="stats"><div><strong>{filtered.filter(e=>e.day>=dateKey(monday)&&e.day<=dateKey(today)).length}</strong>本周</div><div><strong>{filtered.filter(e=>e.day.startsWith(dateKey(today).slice(0,7))).length}</strong>本月</div><div><strong>{filtered.reduce((a,e)=>a+e.minutes,0)}</strong>累计动手分钟</div></div>
 <section className="panel"><label>区域 <select value={area} onChange={e=>setArea(e.target.value)}><option value="">全部区域</option>{[...new Set(entries.map(e=>e.room.name))].map(a=><option key={a}>{a}</option>)}</select></label>
 <div className="spread month"><button aria-label="上个月" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}>‹</button><strong>{month.getFullYear()} 年 {month.getMonth()+1} 月</strong><button aria-label="下个月" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}>›</button></div>
 <div className="calendar">{'一二三四五六日'.split('').map(d=><span key={d}>{d}</span>)}{Array.from({length:(month.getDay()+6)%7},(_,i)=><span key={'blank'+i}/>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{const key=monthKey+'-'+String(i+1).padStart(2,'0');return <button key={key} aria-pressed={selected===key} aria-label={key+(days.has(key)?' 有家务记录':'')} onClick={()=>setSelected(key)}>{i+1}{days.has(key)&&<i/>}</button>})}</div></section>
 <section className="panel"><h2>{selected}</h2>{filtered.some(e=>e.day===selected)?filtered.filter(e=>e.day===selected).map(e=><div className="spread record" key={e.id}><span>{e.task.name} · {e.room.name}{e.partial?' · 部分完成':''}</span><span>{e.minutes} 分钟</span></div>):<p>这一天没有完成记录。</p>}</section>
 <section className="panel"><h2>各类家务上次完成</h2>{categories.filter(last).map(c=><div className="spread record" key={c}><span>{c}</span><span>{last(c)}</span></div>)}{!categories.some(last)&&<p>完成一件家务后，这里会显示日期。</p>}</section></>
}

export type Commit=(fn:(s:State)=>State)=>Promise<void>
function App(){
 const [state,setState]=useState<State>()
 const [tab,setTab]=useState(0)
 const [message,setMessage]=useState('')
 const [clock,setClock]=useState(Date.now())
 const [rolling,setRolling]=useState(false)
 const [finish,setFinish]=useState<'full'|'partial'|null>(null)
 const [minutes,setMinutes]=useState(0)
 const [delay,setDelay]=useState(45)
 const [update,setUpdate]=useState<ServiceWorker>()
 const [cached,setCached]=useState(false)
 useEffect(()=>{
  const refresh=()=>{setClock(Date.now());void load().then(s=>setState(rollover(s))).catch(()=>setMessage('无法读取本机数据，请检查浏览器的存储设置。'))}
  refresh()
  const timer=setInterval(refresh,15000)
  document.addEventListener('visibilitychange',refresh)
  if(import.meta.env.PROD&&'serviceWorker' in navigator){
   navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    const check=()=>{if(reg.waiting)setUpdate(reg.waiting)}
    check()
    reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',check))
    void navigator.serviceWorker.ready.then(()=>setCached(true))
   }).catch(()=>setMessage('离线资源尚未就绪，请联网重开。'))
  }
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[])
 const commit:Commit=async fn=>{try{setState(await change(s=>reconcile(rollover(fn(rollover(s))))));setMessage('')}catch(e){setMessage(e instanceof Error?e.message:'无法保存本机数据。')}}
 if(!state)return <main><h1>生活碎片</h1><p role="status">{message||'正在打开本机数据…'}</p></main>
 const s=state
 const active=s.today.active
 const done=s.entries.filter(e=>!e.extra&&e.day===s.today.day).length
 const end=done>=s.count
 const offer=s.offers[0]
 const pick=async(level:number,reducing=false)=>{
  setFinish(null);setRolling(true);setTimeout(()=>setRolling(false),420)
  await commit(current=>{
   const previous=current.today.active
   const variant=reducing&&previous&&current.tasks.find(t=>t.family===previous.task.family&&t.level===level&&t.enabled&&t.needs.every(n=>current.features.includes(n))&&!current.excluded.includes(t.type))
   const next=variant&&previous?{task:variant,room:previous.room}:draw(current,level)
   if(!next)throw new Error('当前档位没有可用家务，可在设置中调整。')
   return {...current,draws:[...current.draws,{day:current.today.day,area:next.room.type}].slice(-100),today:{...current.today,active:next}}
  })
 }
 function startFinish(partial:boolean){if(active){setMinutes(partial?Math.max(1,Math.ceil(active.task.minutes/2)):active.task.minutes);setFinish(partial?'partial':'full')}}
 return <div className="app" data-theme={s.theme} data-motion={s.motion?'yes':'no'}>
 <header><div className="brand"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 24C6 12 15 7 26 6c-1 11-5 19-17 18Zm0 0 10-10" fill="none" stroke="currentColor" strokeWidth="1.6"/></svg>生活碎片</div><span>{new Date(clock).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})}</span></header>
 <main>
 {update&&<div className="panel spread"><span>新版本已准备好</span><button onClick={()=>{navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});update.postMessage('ACTIVATE')}}>更新应用</button></div>}
 {message&&<p className="notice" role="status">{message}</p>}
 {tab===0&&<>
 <div className="spread intro"><div><h1>今日家务</h1><p>按自己的步调，做一件就好。</p></div><span className="progress" aria-label={`已完成 ${done} 件，目标 ${s.count} 件`}>{done} / {s.count}</span></div>
 {s.onboard&&<section className="panel onboarding"><h2>从你的家开始</h2><p>选择房间和设备，抽到的家务会更适合你。</p><div className="actions"><button onClick={()=>setTab(3)}>配置我的家</button><button onClick={()=>void commit(x=>({...x,onboard:false}))}>跳过</button></div></section>}
 <section className="hero" aria-live="polite"><Art/><div className="hero-body">{active?<><div className="meta">{active.room.name} · {levels[active.task.level]} · 约 {active.task.minutes} 分钟动手</div><h2>{active.task.name}</h2><p>{active.task.standard}。</p></>:<><div className="meta">{end?'今日目标已达成':levels[s.level]+' · 随机家务'}</div><h2>{end?'今天可以收工了':'抽一件小家务'}</h2><p>{end?'想继续时，可以额外抽一件。':'每次只看一件，随时可以换。'}</p></>}</div></section>
 {active?<>{finish?<form className="panel finish" onSubmit={e=>{e.preventDefault();void commit(x=>{if(x.today.active?.task.id!==active.task.id||x.today.active.room.id!==active.room.id||x.today.day!==s.today.day)throw new Error('今日任务已更新，请重新操作。');return log(x,active,minutes,finish==='partial')}).then(()=>setFinish(null))}}><label>实际动手分钟 <input type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label><div className="actions"><button className="primary">{finish==='partial'?'记录部分完成':'记录完成'}</button><button type="button" onClick={()=>setFinish(null)}>返回</button></div></form>:<><div className="actions main-actions"><button className="primary" onClick={()=>startFinish(false)}>完成</button><button onClick={()=>startFinish(true)}>部分完成</button></div><div className="actions subtle"><button onClick={()=>void pick(active.task.level)}>重新抽取</button>{active.task.level>0&&<button onClick={()=>void pick(active.task.level-1,true)}>降低工作量</button>}<button onClick={()=>void commit(x=>({...x,today:{...x.today,active:null}}))}>跳过</button></div></>}</>:<button className="primary roll" onClick={()=>void pick(s.level)}><span className={rolling?'rolling':''}>⚄</span>{end?'额外抽一件':'ROLL'}</button>}
 {offer&&s.remind&&<form className="panel" onSubmit={e=>{e.preventDefault();void commit(x=>linkReminder(x,offer,delay))}}><h2>等洗衣结束后晾衣</h2><label>预计还有 <input type="number" min="1" max="1440" required value={delay} onChange={e=>setDelay(Number(e.target.value))}/> 分钟</label><div className="actions"><button>设置应用内提醒</button><button type="button" onClick={()=>void commit(x=>linkReminder(x,offer,0))}>不用提醒</button></div></form>}
 {s.remind&&s.reminders.map(r=><section className="panel" key={r.id}><h2>{r.due<=clock?'可以晾衣了':'晾衣提醒已设置'}</h2><p>{new Date(r.due).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} · 应用内提醒</p><div className="actions">{r.due<=clock&&<button onClick={()=>void commit(x=>{if(!x.reminders.some(item=>item.id===r.id))return x;const value=prompt('实际动手分钟',String(followTask.minutes));const n=Number(value);if(!Number.isFinite(n)||n<=0||n>1440)return x;return log({...x,reminders:x.reminders.filter(y=>y.id!==r.id)},{task:followTask,room:whole},n,false,true)})}>已晾好</button>}<button onClick={()=>void commit(x=>({...x,reminders:x.reminders.filter(y=>y.id!==r.id)}))}>关闭提醒</button></div></section>)}
 </>}
 {tab===1&&<><h1>生活花园</h1><section className="hero garden"><Art garden growth={s.entries.length}/><div className="hero-body"><h2>{s.entries.length} 片新叶</h2><p>每一次动手，都为花园添一点绿意。</p></div></section></>}
 {tab===2&&<History entries={s.entries}/>}
 {tab===3&&<Settings s={s} commit={commit} cached={cached} report={setMessage} parse={parseBackup}/>}
 </main><nav aria-label="主导航">{tabs.map((t,i)=><button key={t} aria-current={tab===i?'page':undefined} onClick={()=>{setTab(i);setFinish(null)}}><span aria-hidden="true">{symbols[i]}</span>{t}</button>)}</nav></div>
}
createRoot(document.getElementById('root')!).render(<App/>)

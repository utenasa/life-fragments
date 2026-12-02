import {useEffect,useRef,type ReactNode} from 'react'

export const tabs=['今天','家务','房间','日历','设置'] as const
const paths=[
  'M4 10.5h4l2-4 4 10 2-5h4M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  'M3 11 12 4l9 7M5.5 10v10H10v-6h4v6h4.5V10',
  'M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 14h2m4 0h2m-8 3h2m4 0h2',
  'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-5 2v4',
]
export function Navigation({tab,onSelect}:{tab:number;onSelect:(index:number)=>void}){
  return <nav aria-label="主导航">{tabs.map((name,index)=>
    <button type="button" key={name} aria-current={tab===index?'page':undefined} onClick={()=>onSelect(index)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[index]}/></svg>{name}
    </button>)}</nav>
}
export function Segmented<T extends string>({label,choices,value,onChange}:{label:string;choices:readonly T[];value:T;onChange:(value:T)=>void}){
  return <div className="segmented" role="group" aria-label={label}>
    {choices.map(choice=><button type="button" key={choice} aria-pressed={choice===value} onClick={()=>onChange(choice)}>{choice}</button>)}
  </div>
}
export function Sheet({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const element=ref.current
    element?.showModal()
    return ()=>{if(element?.open)element.close()}
  },[])
  return <dialog ref={ref} className="app-sheet" aria-label={title} onCancel={e=>{e.preventDefault();onClose()}}>
    <div className="sheet-grabber" aria-hidden="true"/>
    <div className="spread sheet-title"><h2>{title}</h2><button type="button" className="quiet" onClick={onClose}>关闭</button></div>{children}
  </dialog>
}


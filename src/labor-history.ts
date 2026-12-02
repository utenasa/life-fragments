import type {LaborRecord} from './labor.ts'
import {dateKey} from './model.ts'

type RecordState = {laborRecords:LaborRecord[]}
export type LaborDayPart = {day:string; ms:number; start?:number; end?:number}
type Unit = 'day'|'week'|'month'|'year'
export function dateAt(day:string,hour=0){
  const [y,m,d]=day.split('-').map(Number)
  return new Date(y,m-1,d,hour)
}
export function moveDate(day:string,offset:number){
  const date=dateAt(day,12)
  date.setDate(date.getDate()+offset)
  return dateKey(date)
}
export function firstWeekDay(day:string){
  return moveDate(day,-((dateAt(day,12).getDay()+6)%7))
}
export function moveMonth(day:string,offset:number){
  const [year,month,date]=day.split('-').map(Number)
  const last=new Date(year,month+offset,0).getDate()
  return dateKey(new Date(year,month-1+offset,Math.min(date,last),12))
}
export function bounds(day:string,unit:Unit):[string,string]{
  if(unit==='day')return [day,moveDate(day,1)]
  if(unit==='week'){
    const first=firstWeekDay(day)
    return [first,moveDate(first,7)]
  }
  if(unit==='month'){
    const first=day.slice(0,7)+'-01'
    return [first,moveMonth(first,1)]
  }
  return [day.slice(0,4)+'-01-01',String(Number(day.slice(0,4))+1)+'-01-01']
}
export function laborMilliseconds(record:LaborRecord){
  return record.adjustedMs??record.spans.reduce((sum,span)=>sum+span.end-span.start,0)
}
export function laborParts(record:LaborRecord,from?:string,until?:string):LaborDayPart[]{
  const effective=laborMilliseconds(record)
  const original=record.spans.reduce((sum,span)=>sum+span.end-span.start,0)
  const recordDay=dateKey(new Date(record.startedAt))
  if(!original)return (!from||recordDay>=from)&&(!until||recordDay<until)?[{day:recordDay,ms:effective}]:[]
  const lower=from?dateAt(from).getTime():-Infinity
  const upper=until?dateAt(until).getTime():Infinity
  let previous=0
  const parts:LaborDayPart[]=[]
  for(const span of record.spans){
    const first=Math.max(span.start,lower)
    const last=Math.min(span.end,upper)
    let cursor=first
    while(cursor<last){
      const day=dateKey(new Date(cursor))
      const stop=Math.min(last,dateAt(moveDate(day,1)).getTime())
      const startOffset=previous+cursor-span.start
      const endOffset=previous+stop-span.start
      const ms=record.adjustedMs===undefined?stop-cursor:Math.round(effective*endOffset/original)-Math.round(effective*startOffset/original)
      parts.push({day,ms,start:cursor,end:stop})
      cursor=stop
    }
    previous+=span.end-span.start
  }
  return parts
}
export function laborTotals(records:LaborRecord[],from:string,until:string){
  const byDay:Record<string,number>={}
  const byRoom=new Map<string,number>(), byCategory=new Map<string,number>()
  let total=0
  for(const record of records){
    const parts=laborParts(record,from,until)
    if(!parts.length)continue
    let value=0
    for(const part of parts){
      byDay[part.day]=(byDay[part.day]??0)+part.ms
      value+=part.ms
    }
    total+=value
    byRoom.set(record.room,(byRoom.get(record.room)??0)+value)
    const category=recordCategory(record)
    byCategory.set(category,(byCategory.get(category)??0)+value)
  }
  return {total,byDay,byRoom,byCategory}
}
export function todayLaborMs(state:RecordState,now:number){
  const day=dateKey(new Date(now))
  return laborTotals(state.laborRecords,day,moveDate(day,1)).total
}
export function laborDuration(ms:number){
  const seconds=Math.round(ms/1000)
  if(seconds===0)return ms>0?'不到 1 秒':'0 分钟'
  if(seconds<60)return seconds+' 秒'
  const mins=Math.floor(seconds/60), remaining=seconds%60
  if(mins>=60)return Math.floor(mins/60)+' 小时'+(mins%60?' '+mins%60+' 分钟':'')
  return mins+' 分钟'+(remaining?' '+remaining+' 秒':'')
}
export function calDays(from:string,until:string){
  const days:string[]=[]
  for(let day=from;day<until;day=moveDate(day,1))days.push(day)
  return days
}
export function daysBetween(from:string,until:string){
  return Math.round((dateAt(until,12).getTime()-dateAt(from,12).getTime())/86400000)
}
export function categoryName(category:string){
  const names:Record<string,string>={daily:'每日照料',weekly:'周期维护',rolling:'周期维护',optional:'可选家务',condition:'按需家务',manual:'补录',legacy:'旧版记录'}
  return Object.hasOwn(names,category)?names[category]:category
}


export function recordCategory(record:LaborRecord){
  const id=record.templateId??''
  if(['D01','D02','D03','D06','F05','P01','P02','P03','P04','P05','P06','P12','P13'].includes(id))return '宠物照料'
  if(['D04','D05','E06','M07','S01'].includes(id))return '垃圾处理'
  if(['C08','C09','C10'].includes(id)||/^K\d/.test(id))return '厨房与冰箱'
  if(/^L\d/.test(id)||id==='B06')return '衣物与床品'
  if(/^F\d/.test(id)||['W07','S02'].includes(id))return '地面清洁'
  if(/^W\d/.test(id))return '卫生间清洁'
  if(/^[MP]\d/.test(id))return '工具与维护'
  if(/^[CBES]\d/.test(id)||id==='RESET')return '整理与家具'
  return categoryName(record.category)
}

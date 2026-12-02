import { rows, baselines } from './catalog-data.ts'
import { v3Catalog } from './catalog-v3.ts'
export { taskAliases } from './catalog-v3.ts'

export const rooms = {
  玄关: '侧边储物柜：上层杂物、中部镂空、下层鞋柜',
  客厅: '沙发、小桌子、电视、置物架、两个小储物柜、折叠椅、冰箱、两个垃圾桶、扫拖机器人',
  主卧: '床、书桌、衣柜、塑料椅、垃圾桶',
  卫生间: '蹲厕、淋浴、洗手台、置物架、镜子、地漏、垃圾桶',
  阳台: '脏衣篮、洗衣机、烘干机、猫砂盆及旁边的垃圾桶',
  厨房: '微波炉、空气炸锅、电压力锅、闲置灶台、油烟机、水槽',
  杂物间: '闲置床、衣柜、杂物',
}
export const robotRooms = ['客厅','玄关','主卧']
export const bins = ['客厅 1','客厅 2','主卧','卫生间','阳台猫砂盆旁']
export const weekly: Record<string, number> = {F01:2,L02:1,W02:1,W03:1,W04:1,W07:1}
export const rolling: Record<string, number> = {P01:15,W06:14,W01:2,P12:2,L03:2}
const legacyWeekly:Record<string,number>={L01:2,F01:2,L02:1,W01:1,W02:1,W03:1,W04:1,W07:1}
const legacyRolling:Record<string,number>={P01:15,W06:14,RESET:2}
export type Machine = 'washer'|'dryer'|'air'|'robot'
export type StepTemplate = {
  id: string; label: string; depends: string[]; minutes: number; baseline?: number; durationKey?: string
  scalable: boolean; interruptible: boolean; safety: boolean; machine?: Machine; wait?: boolean
  energy: number; decision: number; operation?: string; hints?:string[]; optional?:boolean; passive?:boolean; guard?:'floor-material'
}
export type TaskTemplate = {
  id:string; name:string; frequency:string; room:string; version:number; steps:StepTemplate[]
  category:'daily'|'weekly'|'rolling'|'optional'; interval:number; instructions:string; resources:Machine[]; mode?:'conditional'; tier?:1|2|3
}
type Group = [number, number, number, string?]
const groups: Record<string, Group[]> = {
  D01:[[0,4,0]],D02:[[0,3,1]],D03:[[0,3,2]],D04:[[0,5,3]],
  L01:[[0,2,4],[2,3,5],[4,5,6],[6,10,7]],
  L02:[[2,3,8],[3,4,9],[4,5,10],[5,6,5],[7,8,6],[9,11,11]],
  F01:[[0,3,12],[3,5,13],[6,8,14]],
  W04:[[0,3,15]],W02:[[0,5,16]],W03:[[0,4,17]],W01:[[0,4,18]],W07:[[0,4,19]],
  W06:[[0,3,20]],C01:[[0,4,21]],C02:[[0,3,22]],B01:[[0,4,23]],L03:[[0,4,24]],
  E01:[[0,3,25]],P01:[[0,7,26]],K01:[[0,4,27]],C08:[[0,3,28]],F02:[[0,3,29]],F03:[[0,5,30]],
}
const durations: Record<string, Partial<Record<number, Machine>>> = {
  L01:{2:'washer',3:'washer',4:'dryer',5:'dryer'},
  L02:{5:'washer',6:'washer',7:'dryer',8:'dryer'},
  L05:{1:'washer',2:'washer',3:'dryer',4:'dryer'},
  P09:{1:'washer',2:'washer'},F01:{4:'robot',5:'robot'},
}
// Only operations with the same physical scope and method share a measurement.
const sharedDurationKeys: Record<string,string> = {
  'L01:2':'washer-start','L02:5':'washer-start','L05:1':'washer-start',
  'L01:4':'dryer-transfer','L02:7':'dryer-transfer','L05:3':'dryer-transfer',
  'RESET:2':'floor-reset','F01:1':'floor-reset',
}
export function stepDurationKey(templateId:string,stepId:string) {
  return sharedDurationKeys[templateId+':'+stepId]??'step:'+templateId+':'+stepId
}
const area:Record<string,string> = {D:'全屋',L:'阳台',F:'全屋',C:'客厅',B:'主卧',W:'卫生间',E:'玄关',P:'阳台',K:'厨房',S:'杂物间',M:'全屋'}
function template(id:string,name:string,frequency:string,instructions:string,custom=false):TaskTemplate {
  const labels = custom?instructions.split(/→|\r?\n/).map(label=>label.trim()).filter(Boolean):instructions.split('。')[0].split('→')
  const steps = labels.map((label,i):StepTemplate => {
    const group = groups[id]?.find(([start,end])=>i>=start&&i<end)
    const machine = durations[id]?.[i]
    const wait = machine !== undefined && /等待|确认/.test(label)
    const baseline = group?.[2]
    const minutes = wait || id==='D05' || id==='L02'&&i<2 ? 0 : group ? baselines[group[2]][1]/(group[1]-group[0]) : 5
    const safety = id==='P01'&&i>=2&&i<=4 || (id==='L01'&&i===4)||(id==='L02'&&i===7)||(id==='L05'&&i===3)
    const operation = id==='D01' ? 'litter' : id==='C01'&&i===0 ? 'surface-trash' : undefined
    return {id:String(i),label,depends:i?[String(i-1)]:[],minutes,baseline,machine,wait,safety,operation,durationKey:stepDurationKey(id,String(i)),
      scalable:(baseline===undefined||baseline>=7)&&!machine&&id!=='D05',interruptible:!machine&&!safety,
      energy:minutes>=12?2:minutes>=5?1:0,decision:/分类|选择|检查/.test(label)?1:0}
  })
  return {id,name,frequency,room:area[id[0]]??'全屋',version:1,steps,instructions,
    resources:[...new Set(steps.flatMap(s=>s.machine?[s.machine]:[]))],
    category:id.startsWith('D')?'daily':legacyWeekly[id]?'weekly':legacyRolling[id]?'rolling':'optional',
    interval:legacyRolling[id]??(frequency.includes('每周')?7:Number(frequency.match(/每(\d+)天/)?.[1]??(frequency.includes('月')?30:0)))}
}
export const legacyCatalog = rows.map(([id,name,frequency,instructions])=>template(id,name,frequency,instructions))
export const reset = {...template('RESET','散落物品与衣物归位','每2天','收走垃圾→脏衣入篮→干衣和散落物品归位'),interval:2}
reset.steps[2].operation='floor-reset'
legacyCatalog.find(t=>t.id==='F01')!.steps[1].operation='floor-reset'
export const catalog = v3Catalog(legacyCatalog)
export function customTemplate(id:string,name:string,frequency:string,instructions:string) {
  const task=template(id,name,frequency,instructions,true)
  return {...task,version:3,steps:task.steps.map(step=>({...step,hints:[],durationKey:'v3:'+id+':'+step.id}))}
}

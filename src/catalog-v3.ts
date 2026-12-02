import type {Machine, StepTemplate, TaskTemplate} from './catalog.ts'

export const taskAliases:Record<string,string> = {
  D01:'D06',D02:'D06',D03:'D06',F05:'D06',
  RESET:'L03',P03:'P13',P05:'P13',P06:'P13',
  W09:'W05',W11:'W02',E02:'E01',K03:'K02',
  M04:'L02',M05:'F03',
}

type Phase = {id:string;label:string;minutes:number;hints:string[];machine?:Machine;wait?:boolean;passive?:boolean;guard?:'floor-material';optional?:boolean;safety?:boolean;operation?:string;durationKey?:string}
type Recipe = {name?:string;room?:string;frequency?:string;category?:TaskTemplate['category'];interval?:number;mode?:'conditional';tier?:1|2|3;phases?:Phase[]}
const phase = (id:string,label:string,minutes:number,hints:string[],options:Partial<Phase>={}):Phase => ({id,label,minutes,hints,...options})
const work = (label:string,minutes:number,...hints:string[])=>[phase('work',label,minutes,hints)]
const wait = (id:string,label:string,machine?:Machine,safety=false)=>phase(id,label,0,[label+'；只在实际结束后确认。'],{machine,wait:true,passive:!machine,safety})
const lazy = (days:number):Recipe=>({category:'optional',interval:days,frequency:days?'每 '+days+' 天随机':'按需',...(days?{}:{mode:'conditional'})})
const every = (days:number,tier:1|2=2):Recipe=>({category:'rolling',interval:days,frequency:'每 '+days+' 天',tier})
const weekly = (count:number):Recipe=>({category:'weekly',interval:count,frequency:'每周 '+count+' 次',tier:2})
const washer = (id:string,label:string,minutes:number,hints:string[])=>phase(id,label,minutes,hints,{machine:'washer',durationKey:'washer-start'})
const dry = (id:string,label:string,minutes:number,hints:string[],safety=true)=>phase(id,label,minutes,hints,{machine:'dryer',durationKey:'dryer-transfer',safety})
const recipes:Record<string,Recipe> = {
  D04:{name:'全屋垃圾收集',phases:work('检查并收集垃圾',3,'检查客厅两个、主卧、卫生间及阳台猫砂盆旁的垃圾桶；猫咪照料时已经处理的垃圾无需重复检查。','收集并封袋放至玄关；按需换垃圾袋。')},
  D05:{name:'带走垃圾',mode:'conditional',phases:work('从玄关带走垃圾',0,'顺路带走并投放到垃圾点；可直接确认。','若专程扔垃圾，可单独记录实际处理时长。')},
  D06:{name:'猫咪日常照料',room:'阳台',category:'daily',frequency:'每日',tier:1,phases:work('照料猫咪',10,'铲猫砂、装袋并按需补砂。','清洗水碗并更换饮水。','检查饭碗，按需清洁及补粮。','按需清理散落猫砂及猫砂盆旁垃圾桶。')},
  L01:{...lazy(0),name:'日常衣物洗烘收纳',phases:[
    phase('sort','收集及分类衣物',3,['收集脏衣。','检查口袋及洗护标签，按需分类。']),
    washer('wash','装入并启动洗衣机',2,['装入本批衣物，按洗护标签选择程序。']),
    wait('washing','等待并确认洗完','washer'),
    dry('transfer','转移湿衣并启动烘干或晾干',2,['先确认适合烘干；否则改用晾干分支。']),
    wait('drying','等待并确认干燥','dryer'),
    phase('putaway','取出干衣、悬挂归位及收尾',8,['先取出烘干机或晾晒处的本批衣物。','按需悬挂、折叠及归位；衣物较多可分次完成这一阶段。','使用烘干机后清理滤网。'],{operation:'laundry-putaway'}),
  ]},
  L02:{...weekly(1),phases:[
    phase('strip','拆除旧床品',5,['确认备用床品，或确认可在就寝前完成洗烘和恢复。','清开床面，拆枕套、被套和床单。']),
    phase('dust','床垫除螨',5,['使用除螨仪吸床垫，按说明清理尘盒、滚刷及滤网后归位。']),
    phase('dress','铺上干净床品',10,['铺床单、套被套和枕套，恢复床铺可用。']),
    washer('wash','启动床品清洗',2,['按标签和机器容量选择程序。']),
    wait('washing','等待并确认床品洗完','washer'),
    dry('transfer','床品转入烘干机',2,['按标签确认适用程序。']),
    wait('drying','等待并确认床品干燥','dryer'),
    phase('putaway','折叠、收纳和设备收尾',6,['收好床品并清理烘干机滤网。']),
  ]},
  L03:{...every(2),name:'散落衣物归位',room:'全屋',phases:[
    phase('dryer','检查烘干机及干衣收纳',4,['查看烘干机和晾晒区；若有正在洗烘的批次，在该批次的收纳阶段继续。','干衣分类、悬挂或折叠归位。'],{operation:'laundry-putaway',optional:true}),
    phase('sofa','整理沙发上的衣物',3,['脏衣入篮，干衣悬挂或按需折叠。'],{operation:'clothes-sofa',optional:true}),
    phase('bed','整理床上的衣物',3,['脏衣入篮，干衣悬挂或按需折叠。'],{operation:'clothes-bed',optional:true}),
  ]},
  L04:lazy(14),
  L05:{...lazy(7),name:'毛巾浴巾清洗',phases:[
    washer('wash','检查、收取并启动清洗',3,['检查是否需要清洗；适合时可随日常洗衣处理。','如独立清洗，装机并启动。']),
    wait('washing','等待并确认洗完','washer'),
    dry('transfer','毛巾转入烘干机',2,['检查洗护要求；按程序转烘。']),
    wait('drying','等待并确认干燥','dryer'),
    phase('putaway','更换、收纳并清理滤网',4,['取出干毛巾，清理滤网并归位。']),
  ]},
  L06:{...lazy(0),phases:[phase('wash','按材质清洁鞋子',5,['先检查材质；适用时清洗鞋子。']),wait('drying','确认鞋子已充分干燥'),phase('putaway','鞋柜归位',1,['完全干燥后收回鞋柜。'])]},
  L07:{...lazy(45),room:'客厅',phases:[phase('wash','拆下并按标签清洗',7,['先确认可拆洗并遵守标签。']),wait('drying','确认布套已干燥'),phase('putaway','重新安装布套',4,['待干后重新安装。'])]},
  L08:{...lazy(0),phases:[phase('wash','按标签清洗枕芯被芯',7,['温和处理，按标签操作。']),wait('drying','确认芯体已充分干燥'),phase('putaway','套好或收纳',4,['彻底干燥后套好或防潮收纳。'])]},
  F01:{...weekly(2),phases:[
    phase('prepare','前置地面整理',5,['默认整理客厅、玄关和主卧。','捡起垃圾、移动电线和障碍物。','地面已适合清扫时可跳过；也可按房间分批保存。'],{operation:'floor-reset',optional:true}),
    phase('launch','准备并启动机器人',1,['检查尘盒、水箱和拖布，启动清扫。'],{machine:'robot'}),
    wait('cleaning','等待并确认机器人运行结束','robot'),
    phase('reset','设备清理和收尾',1,['按需清理尘盒、拖布和剩余污水，设备归位。']),
  ]},
  F02:{...lazy(7),phases:work('吸尘遗漏区域',8,'每次只选一个区域，处理墙角、床下、家具缝隙，再按需清尘盒。')},
  F03:{...lazy(30),phases:[
    phase('prepare','确认材质并除尘',3,['确认地面可以使用蒸汽。','已有有效除尘可抵扣清扫，但仍需确认材质。'],{guard:'floor-material',operation:'dust-before-steam'}),
    phase('mop','蒸汽深拖及清洁拖把',9,['只拖一个适用区域。','洗拖布、晾干、按说明处理水箱、工具归位。']),
  ]},
  F04:lazy(0),
  F06:{...lazy(7),name:'阳台全面地面清洁',room:'阳台',phases:work('清洁阳台地面',6,'移开阻挡、清扫地面、按材质擦洗并归位。')},
  F07:{...lazy(14),name:'厨房地面清洁',room:'厨房',phases:work('清洁厨房地面',5,'收起障碍物，扫净并按需擦洗地面。')},
  C01:{...lazy(3),phases:work('整理并擦小桌',5,'丢垃圾、移动杯子、常用物品归位并擦桌。')},
  C02:{...lazy(3),name:'沙发复位',phases:work('复位沙发',4,'检查衣物；脏衣入篮、干衣归位。','处理未归位杂物并整理坐垫。')},
  C11:{...lazy(7),name:'沙发深度清洁',room:'客厅',phases:work('吸猫毛及清洁沙发缝隙',8,'吸猫毛、靠垫及沙发缝隙，用后按需清尘盒。')},
  C03:lazy(7),C04:lazy(14),C05:lazy(14),C06:{...lazy(7),name:'折叠椅整理'},
  C07:{...lazy(0),name:'快递及包装整理'},
  C08:{...lazy(7),name:'冰箱食品检查',phases:work('检查冰箱食品',5,'检查食用期限与状态，按需弃置并归位。')},
  C09:{...lazy(30),name:'冰箱内部清洁',phases:work('清理冰箱一层',5,'临时取出食品，擦层板及内壁后及时放回。')},
  C10:{...lazy(30),name:'冰箱外部清洁',phases:work('擦冰箱外部',3,'擦外壳、把手与门封。')},
  B01:lazy(3),
  B02:{...lazy(3),phases:work('床铺复位',4,'检查衣物；脏衣入篮、干衣归位。','清除床上杂物并整理被枕。')},
  B03:lazy(7),B04:lazy(30),B05:lazy(7),B06:lazy(0),
  W01:{...every(2),name:'毛发及地漏表面',phases:work('清理毛发及地漏表面',3,'收集可见地面及地漏表面毛发，丢垃圾并洗手。')},
  W02:{...weekly(1),name:'蹲厕及厕刷清洁',phases:work('清洁蹲厕及厕刷',7,'按清洁剂说明刷洗蹲厕和周边，冲洗；清洁、沥干并归位厕刷。')},
  W03:{...weekly(1),name:'洗手台清洁',phases:work('清洁洗手台',7,'移走日用品，清洁盆、龙头、台面，冲洗或擦干后归位。')},
  W04:{...weekly(1),name:'镜子清洁',phases:work('清洁镜子',3,'擦净镜面并去除水渍。')},
  W05:{...lazy(7),name:'置物架及洗漱用品整理',phases:work('整理置物架和洗漱用品',5,'处理空瓶和积水，检查余量并按需补充。')},
  W06:{...every(14),name:'淋浴区除垢',phases:work('淋浴区除垢',8,'清开淋浴区，用适用方法去除墙面和花洒水垢后冲净。')},
  W07:{...weekly(1),name:'卫生间地面刷洗',phases:work('刷洗卫生间地面',10,'先移走地面垃圾、清除毛发及地漏表面毛发，再刷洗、冲净并清积水。')},
  W08:lazy(14),W10:lazy(30),
  E01:{...lazy(3),name:'玄关日常整理',phases:work('鞋子归位及镂空区整理',5,'常穿鞋归位；清垃圾并整理随手物品，按需擦拭。')},
  E03:lazy(14),E04:lazy(30),E05:lazy(30),
  E06:{...lazy(0),phases:[phase('pack','分类封装并放玄关',3,['分类纸箱包装并放到玄关。']),phase('take','出门时带走纸箱',0,['顺路带走，扔垃圾任务也可确认。'],{operation:'take-trash'})]},
  P01:{...every(15),name:'彻底更换猫砂',phases:[
    phase('prepare','备齐猫砂及工具',2,['确认有足够的新砂和清洗工具，再开始倒砂。']),
    phase('empty','倒空旧砂并封装',3,['倒旧砂、封装；接下来优先恢复猫砂盆。']),
    phase('restore','清洗、擦干并倒入新砂',8,['洗盆、冲净、擦干，倒入新砂让猫砂盆恢复可用。'],{safety:true}),
    phase('finish','清周边、收工具及处理垃圾',2,['清理散落猫砂，归位工具。']),
  ]},
  P02:lazy(7),
  P04:{...lazy(0),phases:[phase('wash','清洗空储粮桶',4,['仅换粮或空桶时清洗。']),wait('drying','确认储粮桶彻底干燥'),phase('fill','补粮并密封',2,['彻底干燥才补新粮。'])]},
  P07:lazy(14),P08:lazy(14),
  P09:{...lazy(0),name:'洗衣机筒清洁',phases:[washer('wash','启动洗衣机自清洁',3,['按说明书和适用程序启动。']),wait('washing','等待并确认筒清洁结束','washer'),phase('finish','清残水并复位',2,['按说明处理残水并复位。'])]},
  P10:lazy(0),P11:{...lazy(14),phases:work('整理阳台台面及置物区',6,'清理并归位杂物，擦台面和可触及窗台。')},
  P12:{...every(2,1),name:'给猫梳毛',room:'阳台',phases:work('给猫梳毛',5,'猫状态放松时轻柔梳理，按需收拾掉落的毛。')},
  P13:{...lazy(7),name:'猫用品维护',room:'阳台',phases:work('维护猫用品',6,'检查储粮桶余量及密封、擦外部。','清洗并擦干猫砂铲。','检查库存并按需记录采购。')},
  P14:{...lazy(30),name:'洗衣机门封及洗涤剂盒',room:'阳台',phases:work('清洁门封及洗涤剂盒',5,'按说明检查门封积水与污物，清洁洗涤剂盒后复位。')},
  K01:{...lazy(7),name:'微波炉清洁',phases:work('清洁微波炉',5,'清残渣、清洁转盘和内壁，擦干后复位。')},
  K02:{...lazy(14),name:'水槽及台面清洁',phases:work('清洁水槽及台面',5,'移走杂物，清洁水槽、龙头、适用滤网和台面。')},
  K04:lazy(0),K05:lazy(0),
  K06:{...lazy(30),name:'闲置电器及灶台除尘',phases:work('闲置电器及灶台除尘',5,'关闭及按需断电，擦闲置电器外部、灶台及周边积灰。')},
  K07:lazy(30),K08:{...lazy(30),name:'橱柜局部整理',phases:work('整理一小区橱柜',5,'检查用品和过期食品，除尘后按类归位。')},
  S01:{...lazy(30),name:'杂物间垃圾'},S02:{...lazy(30),name:'杂物间地面'},S03:{...lazy(30),name:'杂物间局部整理'},
  S04:lazy(30),S05:lazy(0),
  M01:lazy(7),M02:lazy(30),
  M03:{...lazy(0),name:'吸尘器滤网维护',phases:[phase('wash','按说明清洁适用滤网',5,['处理尘盒；确认滤网可清洁的方式。']),wait('drying','确认滤网彻底干燥'),phase('finish','复位吸尘器滤网',2,['彻底干燥后才装回。'])]},
  M06:{...lazy(0),phases:[phase('wash','清洗抹布',3,['按需分类清洗。']),wait('drying','确认抹布干燥'),phase('finish','抹布分类归位',1,['干燥后收纳。'])]},
  M07:{...lazy(14),name:'彻底清洗一个垃圾桶',phases:[phase('wash','清洗垃圾桶内外',4,['选一个桶，清空并清洗。']),wait('drying','确认垃圾桶干燥'),phase('finish','套袋并放回',1,['套新袋并复位。'])]},
  M08:lazy(30),M09:lazy(30),M10:lazy(30),M11:lazy(30),M12:lazy(7),
}

function phasesOf(id:string,template:TaskTemplate,recipe:Recipe):StepTemplate[]{
  const steps=recipe.phases??work(recipe.name??template.name,Math.max(1,Math.min(8,Math.round(template.steps.reduce((n,x)=>n+x.minutes,0)/2))),
    ...template.steps.map(x=>x.label),...(
      ['K04','K05'].includes(id)?['完全冷却后处理。断电；压力锅必须先按说明泄压。']:[]))
  return steps.map((stage,index)=>({
    ...stage,depends:index?[steps[index-1].id]:[],
    safety:!!stage.safety, scalable:false,interruptible:!stage.wait,energy:0,decision:0,
    durationKey:stage.durationKey??'v3:'+id+':'+stage.id,
  }))
}

export function v3Catalog(old:TaskTemplate[]){
  const result:TaskTemplate[]=old.filter(t=>!taskAliases[t.id]).map(t=>({...t}))
  for(const id of ['D06','F06','F07','C11','P12','P13','P14']){
    result.push({id,name:'',frequency:'',room:'全屋',version:0,category:'optional',interval:0,steps:[],instructions:'',resources:[]})
  }
  return result.map(t=>{
    const recipe=recipes[t.id]??{}
    const steps=phasesOf(t.id,t,recipe)
    const category=recipe.category??t.category
    return {...t,...recipe,version:3,category,steps,
      instructions:steps.flatMap(step=>step.hints??[]).join('；'),
      resources:[...new Set(steps.flatMap(step=>step.machine?[step.machine]:[]))],
    }
  })
}


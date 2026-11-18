import { EQUIPMENT_TYPES, INDUSTRIAL_SCENE_SCHEMA, validateIndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

// 名义尺寸（米）：图纸只给示意拓扑，尺寸必须由调用方显式覆盖才可信。
const sizes = { basin: [8, 3, 6], 'circular-basin': [8, 3, 8], tank: [3, 4, 3], pump: [2, 1.2, 1.2], blower: [2.4, 1.8, 1.4], mixer: [1, 3, 1], scraper: [6, 1, 6], motor: [1.6, 0.9, 0.9], valve: [1, 1, 1], filter: [8, 3, 6], 'heat-exchanger': [2, 2, 1.2], 'cooling-tower': [6, 8, 6] }

// 2D 图元 → 3D 设备族的默认语义映射。这是「图元库语义」而不是几何换算：
// 一个图元只能挑一个设备族，能用但不精确的映射（horizontal-tank → tank）单独在转换时报警。
// 宿主可以整体替换（symbolMapping），但替换值必须是 DSL 里真实存在的设备类型。
export const SYMBOL_EQUIPMENT_TYPES = Object.freeze({
  'centrifugal-pump': 'pump', 'gear-pump': 'pump', 'submersible-pump': 'pump', 'screw-pump': 'pump',
  'dosing-pump': 'pump', pump: 'pump',
  'vertical-tank': 'tank', 'horizontal-tank': 'tank', 'pressure-vessel': 'tank', reactor: 'tank',
  'dosing-tank': 'tank', tank: 'tank',
  'gate-valve': 'valve', 'control-valve': 'valve', 'check-valve': 'valve', 'solenoid-valve': 'valve',
  'butterfly-valve': 'valve', 'ball-valve': 'valve', 'globe-valve': 'valve', 'safety-valve': 'valve',
  'pressure-reducing-valve': 'valve', 'foot-valve': 'valve', valve: 'valve',
  // 渠道闸门与三种带执行器的阀门仍是阀门族：3D 侧阀体、法兰、阀杆通用，执行器未单独建模。
  'sluice-gate': 'valve', 'pneumatic-ball-valve': 'valve', 'electric-gate-valve': 'valve', 'pinch-valve': 'valve',
  'air-release-valve': 'valve',
  fan: 'blower', 'roots-blower': 'blower', blower: 'blower', compressor: 'blower', basin: 'basin',
  'rectangular-basin': 'basin', 'aeration-basin': 'basin', 'membrane-bioreactor': 'basin',
  // 沉砂池、紫外消毒渠、隔油池、调节池、接触消毒池都是池体，3D 侧按矩形池表达。
  'grit-chamber': 'basin', 'uv-disinfection': 'basin', 'oil-separator': 'basin',
  'equalization-basin': 'basin', 'chlorine-contact-tank': 'basin',
  'circular-basin': 'circular-basin', clarifier: 'circular-basin', mixer: 'mixer', agitator: 'mixer',
  'submersible-mixer': 'mixer',
  scraper: 'scraper', 'bar-screen': 'filter', 'sludge-dewatering': 'scraper',
  // 活性炭吸附柱与滤池同为「罐体 + 颗粒滤料层」，3D 侧按 filter 族表达。
  'activated-carbon': 'filter',
  // 消化池是带穹顶的立式罐，3D 侧 tank 族本身就有上下封头。
  digester: 'tank',
  motor: 'motor',
  // 图元库里已有、之前没有 3D 家族的三种水处理设备。
  filter: 'filter', 'heat-exchanger': 'heat-exchanger', 'cooling-tower': 'cooling-tower',
  // 预处理 / 深度处理段：转鼓格栅与砂滤池都是「池体 + 滤料层」，落在 filter 族；
  // 砂水分离器下半部是集水箱，落在 tank 族；配水井、提升泵站、厌氧/缺氧/SBR/臭氧接触池
  // 主体都是混凝土池体，落在 basin 族；污泥浓缩池是圆池 + 锥底，落在 circular-basin 族。
  'rotary-drum-screen': 'filter', 'sand-filter': 'filter', 'grit-separator': 'tank',
  'distribution-well': 'basin', 'lift-station': 'basin', 'anaerobic-tank': 'basin',
  'anoxic-tank': 'basin', 'sbr-tank': 'basin', 'ozone-contact-tank': 'basin',
  'sludge-thickener': 'circular-basin',
  // 生物 / 物化处理段：氧化沟（环形池）、气浮池、中和池主体都是混凝土池体，落在 basin 族；
  // 除臭塔是立式塔体（塔内填料层不建模）→ tank；粉料仓与沼气柜是筒体 / 球壳容器 → tank；
  // 蠕动泵是软管泵，泵头 + 驱动落在 pump 族；板框压滤机与斗式提升机同属「机架 + 驱动」→ scraper。
  'oxidation-ditch': 'basin', 'air-flotation': 'basin', 'neutralization-tank': 'basin',
  'deodorization-tower': 'tank', 'peristaltic-pump': 'pump', 'plate-frame-press': 'scraper',
  'bucket-elevator': 'scraper', silo: 'tank', 'gas-holder': 'tank',
  // 阀型扩充：针阀 / 旋塞阀 / 隔膜阀 / 角阀 / 刀闸阀 / 电动蝶阀 / 浮球阀的 3D 侧都是阀体 + 法兰 + 阀杆，
  // 阀针、塞体、隔膜、刀刃、执行器与浮球连杆不建模，统一落在 valve 族并在报告里逐台说明。
  'needle-valve': 'valve', 'plug-valve': 'valve', 'diaphragm-valve': 'valve', 'angle-valve': 'valve',
  'knife-gate-valve': 'valve', 'motorized-butterfly-valve': 'valve', 'float-valve': 'valve',
  // 加药撬是一整套「罐 + 泵 + 管路」，3D 侧没有撬块族，按立式罐表达；污泥干化机是卧式圆筒 + 夹套 → tank。
  'chemical-dosing-skid': 'tank', 'sludge-dryer': 'tank',
  // 生物滤池与湿式洗涤塔的主体是「池体 / 塔体 + 滤料层」，落在 filter 族；反渗透撬按压力膜壳 → tank。
  biofilter: 'filter', 'wet-scrubber': 'filter', 'ro-skid': 'tank',
  // 三项容器：加药日用罐、污泥料斗、水封罐。
  'chemical-day-tank': 'tank', 'sludge-hopper': 'tank', 'water-seal-tank': 'tank',
  // 卧式离心脱水机与带式脱水机同属脱水设备 → scraper；柱塞泵 → pump；皮带输送机 → scraper。
  'sludge-centrifuge': 'scraper', 'plunger-pump': 'pump', 'belt-conveyor': 'scraper',
  // 第九轮扩充：水环真空泵与立式长轴泵都是「泵壳 + 叶轮 + 轴 + 电机」→ pump，
  // 偏心叶轮、壳底水环、穿水面的长轴与喇叭口滤网不建模。
  'vacuum-pump': 'pump', 'vertical-turbine-pump': 'pump',
  // 螺旋压榨机与带式脱水机同为「机架 + 驱动」的污泥处理设备 → scraper（螺旋与滤筒不建模）。
  'screw-press': 'scraper',
  // 活塞空压机是容积式压缩机，与鼓风机族同为「机壳 + 电机」→ blower（曲轴箱与飞轮不建模）。
  'piston-compressor': 'blower',
  // 三通阀 / 排泥阀 / 背压阀 / 真空破坏阀在 3D 侧都是阀体 + 法兰 + 阀杆 → valve，
  // 支路、活塞缸、弹簧罩与百叶格栅不建模。
  'three-way-valve': 'valve', 'mud-valve': 'valve', 'back-pressure-valve': 'valve', 'vacuum-breaker': 'valve',
  // 锥底罐、气液分离器、调压塔是筒体 + 封头 → tank；臭氧发生器没有机柜族，按罐体表达外壳。
  'cone-bottom-tank': 'tank', 'gas-liquid-separator': 'tank', 'surge-tank': 'tank', 'ozone-generator': 'tank',
  // 软化器、多介质过滤器、保安过滤器都是「罐体 + 滤料层」→ filter。
  softener: 'filter', 'multimedia-filter': 'filter', 'cartridge-filter': 'filter',
  // 斜管沉淀池与人工湿地的主体是混凝土池体 → basin（斜板束与湿生植物不建模）。
  'lamella-clarifier': 'basin', wetland: 'basin',
  // 第十二轮扩充：渣浆泵是重载离心泵 → pump；离心鼓风机与罗茨鼓风机同为「机壳 + 电机」→ blower。
  'slurry-pump': 'pump', 'centrifugal-blower': 'blower',
  // 振动筛的筛箱按滤池（池体 + 筛面层）表达；湿式沼气柜的水槽 + 钟罩两层筒体、石灰料仓的筒体 + 锥斗 → tank。
  'vibrating-screen': 'filter', 'methane-holder': 'tank', 'lime-silo': 'tank',
  // 四种新阀在 3D 侧都是阀体 + 法兰 + 阀杆 → valve（薄阀体、先导阀、活塞缸与铰接阀瓣不建模）。
  'wafer-butterfly-valve': 'valve', 'pressure-sustaining-valve': 'valve',
  'piston-valve': 'valve', 'swing-check-valve': 'valve',
  // 絮凝池与太阳能干化棚的主体都是围合空间 → basin；膜组件是框架内的膜堆 → filter。
  'flocculation-tank': 'basin', 'solar-dryer': 'basin', 'membrane-module': 'filter',
  // 第十三轮扩充：四种新阀在 3D 侧都是阀体 + 法兰 + 阀杆 → valve。
  'pressure-vacuum-valve': 'valve', 'steam-trap': 'valve',
  'thermostatic-valve': 'valve', 'butterfly-check-valve': 'valve',
  // 四只新容器的筒体 + 上下封头 → tank（卧式的定期排污罐按立式罐近似）。
  'flash-tank': 'tank', 'expansion-tank': 'tank', 'floating-roof-tank': 'tank', 'blowdown-tank': 'tank',
  // 滴滤池与生物转盘是「池体 + 生物膜载体层」→ filter；化粪池与蛋形消化池的主体是池体 → basin。
  'trickling-filter': 'filter', 'rotating-biological-contactor': 'filter',
  'septic-tank': 'basin', 'egg-digester': 'basin',
  // 笼式粉碎机、碟式分离机是「机架 + 驱动」→ scraper；螺杆压缩机 → blower；液压站按罐体表达油箱。
  'cage-mill': 'scraper', 'disc-separator': 'scraper',
  'screw-compressor': 'blower', 'hydraulic-power-pack': 'tank',
  // 第十四轮扩充：四种新阀的阀体 + 法兰 + 阀杆 → valve。
  'eccentric-plug-valve': 'valve', 'pilot-operated-relief-valve': 'valve',
  'double-block-bleed-valve': 'valve', 'butterfly-gate': 'valve',
  // 五只新容器的筒体 + 封头 → tank（卧式分液罐与卧式转筒按立式罐近似）。
  'atmospheric-storage-tank': 'tank', 'knock-out-drum': 'tank',
  'degasser-tower': 'tank', 'salt-brine-tank': 'tank', 'dewatering-tank': 'tank',
  // 转筒干燥机是卧式筒体 → tank；锤式破碎机与冷水机组都是「机架 + 驱动」→ scraper / blower。
  'rotary-drum-dryer': 'tank', 'hammer-mill': 'scraper', 'chiller-unit': 'blower',
  // 事故池、污泥塘、渗滤液塘的主体是围合水体空间 → basin。
  'emergency-basin': 'basin', 'sludge-lagoon': 'basin', 'leachate-pond': 'basin',
  // 第十五轮扩充：回转窑与切粒机是「筒体 / 机架 + 驱动」→ tank / scraper；
  // 除氧器、热水罐、混合罐都是筒体 + 封头 → tank；砂水分离分级机的主体是池体 → basin。
  'rotary-kiln': 'tank', pelletizer: 'scraper',
  deaerator: 'tank', 'hot-water-tank': 'tank', 'mixing-tank': 'tank',
  'grit-classifier': 'basin',
  // 第十六轮扩充：锅炉锅筒与板式换热器板束落在最接近的既有族；柱塞泵的料斗与双缸料筒按 pump；
  // 三种过滤/精处理设备都是「罐体 / 池体 + 滤料」→ filter；次氯酸钠发生器的三只箱体按 tank。
  'steam-boiler': 'tank', 'plate-heat-exchanger': 'heat-exchanger', 'sludge-paste-pump': 'pump',
  'vacuum-filter': 'filter', 'disc-filter': 'filter', 'condensate-polisher': 'filter',
  'hypochlorite-generator': 'tank'
})

// 借族表达的图元：3D DSL 的族群是固定的（新增族要同时写几何构造器），
// 这些设备先落到形状最接近的族上，并在报告里逐台说明，避免「静默降级」。
const APPROXIMATED_SYMBOLS = new Set([
  'horizontal-tank', // 卧式罐 → 立式 tank
  'reactor', // 反应釜的搅拌结构 3D 侧未建模
  'compressor', // 压缩机按鼓风机族
  'membrane-bioreactor', // 膜组件未建模，按池体
  'bar-screen', // 栅条未建模，按滤池
  'sludge-dewatering', // 压辊与滤带未建模，按刮泥机
  'submersible-mixer', // 潜水搅拌机的水下卧式安装与导杆未建模，按立式搅拌机
  'activated-carbon', // 立式炭柱按矩形滤池表达，只保留滤料层
  'sluice-gate', // 门框与启闭机未建模，按阀门族
  'pneumatic-ball-valve', // 气缸与气源管未建模，按阀门族
  'electric-gate-valve', // 电动执行器未建模，按阀门族
  'pinch-valve', // 胶管夹板未建模，按阀门族
  'air-release-valve', // 浮球与排气帽未建模，按阀门族
  'rotary-drum-screen', // 鼓面栅条与冲洗水管未建模，按滤池
  'grit-separator', // 倾斜螺旋提升槽未建模，只保留下部集水箱（按立式罐）
  'sludge-thickener', // 池底锥斗与中心导流筒未建模，按圆池
  'lift-station', // 井内潜污泵与出水立管未建模，按池体
  'deodorization-tower', // 塔内三层填料与顶部风机箱未建模，只保留立式塔体
  'plate-frame-press', // 滤板组、主梁与液压缸未建模，按刮泥机的机架 + 驱动
  'bucket-elevator', // 料斗、头轮与驱动未建模，按刮泥机的机架 + 驱动
  'silo', // 锥斗、支腿与卸料阀未建模，按立式罐
  'gas-holder', // 球壳按立式罐表达，赤道焊缝与导轨只留在 2D
  'peristaltic-pump', // 泵头压辊与软管未建模，按离心泵族
  'needle-valve', // 阀针与长丝杠未建模，按阀门族
  'plug-valve', // 锥形塞体与方头未建模，按阀门族
  'diaphragm-valve', // 橡胶隔膜与堰未建模，按阀门族
  'angle-valve', // 90° 弯角阀体按直通阀体表达，进出口相对位置会变
  'knife-gate-valve', // 薄体对夹结构与刀刃未建模，按阀门族
  'motorized-butterfly-valve', // 电动执行器未建模，按阀门族
  'float-valve', // 浮球与连杆未建模，按阀门族
  'chemical-dosing-skid', // 撬块上的计量泵与管路未建模，只保留溶药箱（按立式罐）
  'sludge-dryer', // 卧式筒体按立式罐表达，内部桨叶轴与蒸汽夹套未建模
  'biofilter', // 球形滤料与曝气支管未建模，按滤池（池体 + 滤料层）
  'wet-scrubber', // 喷淋层、循环泵与圆顶未建模，按滤池
  'ro-skid', // 卧式膜壳按立式罐表达，膜元件与集管未建模
  'chemical-day-tank', // 方罐按圆罐表达，外挂液位管未建模
  'sludge-hopper', // 锥斗、顶部格栅与螺旋出料未建模，按立式罐
  'water-seal-tank', // 插入液面以下的进气管未建模，按立式罐
  'sludge-centrifuge', // 转鼓、螺旋与双驱动未建模，按刮泥机的机架 + 驱动
  'plunger-pump', // 外露柱塞与减速箱未建模，按离心泵族
  'belt-conveyor', // 倾斜皮带与托辊未建模，按刮泥机的机架 + 驱动
  // 第九轮扩充的 17 条：都是「形状最近」的借族，不逐台建几何。
  'vacuum-pump', // 偏心叶轮、壳底水环月牙与密封水管未建模，按离心泵族
  'vertical-turbine-pump', // 长轴、导轴承与吸水喇叭口滤网未建模，按立式泵族
  'screw-press', // 螺旋、滤筒与阶梯收口的锥段未建模，按刮泥机的机架 + 驱动
  'piston-compressor', // 曲轴箱、辐条飞轮与活塞杆未建模，按鼓风机族
  'three-way-valve', // 垂直支路未建模，3D 侧只有直通阀体，出口数量会少一个
  'mud-valve', // 顶部活塞缸与角式出口未建模，按直通阀体表达
  'back-pressure-valve', // 拱罩、弹簧组与调节螺母未建模，按阀门族
  'vacuum-breaker', // 百叶格栅、伞形帽与进气弧未建模，按阀门族
  'cone-bottom-tank', // 60° 锥底、支腿与人孔未建模，按立式罐的平底 + 封头
  'gas-liquid-separator', // 人字除雾板与切向进气管未建模，只保留筒体
  'surge-tank', // 拱顶、空气接管与罐内水位未建模，按立式罐
  'ozone-generator', // 放电管、电源模块与指示灯未建模，按罐体表达机柜外壳
  'softener', // 树脂层、多路阀与盐箱未建模，只保留罐体 + 滤料层
  'multimedia-filter', // 三层分级滤料与多路阀未建模，按滤池的单一滤料层
  'cartridge-filter', // 滤芯束与差压表未建模，按滤池的罐体 + 滤料层
  'lamella-clarifier', // 斜板束、集水槽与集泥斗未建模，按矩形池体
  'wetland', // 湿生植物与床体分层未建模，按池体 + 水面
  // 第十二轮扩充：只有两条是「形状最近」的借族；渣浆泵、四种阀与三只容器/池体的族是准确的，不进近似集。
  'centrifugal-blower', // 蜗舌、扩压出口与叶轮叶片未建模，按鼓风机族的机壳 + 电机
  'vibrating-screen', // 倾斜筛面、筛孔与弹簧支座未建模，按滤池的池体 + 滤料层
  // 第十三轮扩充：八条是「形状最近」的借族（轮廓族本身就不对，
  // 与「族对、只是池内 / 罐内件不建模」的那一类分开报）。四种新阀、闪蒸罐、内浮顶罐、
  // 滴滤池与化粪池的族是准确的，不进近似集；罐内折流板、浮盘、布水器与隔墙属于「不建模的池内件」。
  'cage-mill', // 立式笼形转子按刮泥机的机架 + 驱动表达，笼条、剪切盘与锥形出料段未建模
  'disc-separator', // 碟片组、立式转鼓与轻重相出口未建模，按刮泥机的机架 + 驱动
  'screw-compressor', // 一对啮合螺杆与端盖未建模，按鼓风机族的机壳 + 电机
  'hydraulic-power-pack', // 只在 3D 保留油箱（按立式罐），电机泵组、蓄能器与阀组不建模
  'expansion-tank', // 球形罐体按立式罐表达，气囊 / 气腔与预充气嘴未建模
  'blowdown-tank', // 卧式筒体按立式罐表达，罐内排污分配管与排汽口未建模
  'rotating-biological-contactor', // 半浸没转盘组按滤池（池体 + 载体层）表达，盘片与中心轴未建模
  'egg-digester', // 蛋形轮廓按矩形池体表达，外部搅拌器与沼气管未建模
  // 第十四轮扩充：八条是「形状最近」的借族。四种新阀、五只新容器的族是准确的
  // （阀体 / 筒体 + 封头对得上），只有内部件与附件不建模的那一类不进近似集；
  // 这里列的是轮廓族本身就不对的，转换报告必须逐台说明。
  'eccentric-plug-valve', // 偏心塞心与单侧座圈未建模，按阀门族
  'pilot-operated-relief-valve', // 先导阀与导压管未建模，按阀门族
  'double-block-bleed-valve', // 第二只阀与中间排放支路未建模，只保留一只直通阀体
  'butterfly-gate', // 门框与启闭机未建模，按阀门族
  'knock-out-drum', // 卧式筒体按立式罐表达，丝网除雾带与切向进气未建模
  'rotary-drum-dryer', // 卧式筒体按立式罐表达，滚圈托轮、扬料板与热风炉未建模
  'hammer-mill', // 锤头、转子与筛格未建模，按刮泥机的机架 + 驱动
  'chiller-unit', // 蒸发器 / 压缩机 / 冷凝器三段撬块未建模，按鼓风机族的机壳 + 风机
  // 第十五轮扩充：五条是「形状最近」的借族。砂水分离分级机的 basin 族本身是对的
  // （池体 + 水面），池底螺旋与出砂管属于池内件，按上面的口径不进近似集。
  'rotary-kiln', // 倾斜卧筒按立式罐表达，滚圈托轮、燃烧室与进 / 出料罩未建模
  'pelletizer', // 卧筒机膛与端面刀盘按刮泥机的机架 + 驱动表达，孔板与切刀未建模
  'deaerator', // 卧式除氧头 + 立式给水箱压成一只立式罐，落水管与除氧盘未建模
  'hot-water-tank', // 侧挂温度计套管、呼吸帽与罐内温度分层未建模，按立式罐
  'mixing-tank', // 顶置电机、双层桨与挡板未建模，按 tank 的筒体 + 封头表达
  // 第十六轮扩充：六条是「形状最近」的借族。凝结水精处理混床的 filter 族本身是对的
  // （罐体 + 树脂层），酸碱再生管路属于附件，按上面的口径不进近似集。
  'steam-boiler', // 锅筒按立式罐表达，炉膛、燃烧器与烟道未建模
  'plate-heat-exchanger', // 板束按管壳式换热器表达，压紧梁与角孔接管未建模
  'sludge-paste-pump', // 双缸料筒按离心泵表达，料斗、格栅与液压站未建模
  'vacuum-filter', // 转鼓按矩形滤池表达，分配头、滤布与刮刀未建模
  'disc-filter', // 盘组按滤池（池体 + 滤料层）表达，滤盘与空心轴未建模
  'hypochlorite-generator' // 三只箱体压成一只立式罐，电解槽电极与整流器未建模
])
// 池体族的「池内工艺件」（曝气器、紫外灯管、集砂斗、折流板、搅拌器）一律不在 3D 侧建模，
// 但池体 + 水面本身就是正确的结构族，所以不逐台报近似 —— 否则每条池子都带一条噪声警告，
// 真正的形状降级（上面的集合）会被淹掉。需要池内件时由宿主用 combination/自定义几何补。
// 氧化沟的表曝机与环流、气浮池的溶气释放器与浮渣层、中和池的加药立管与 pH 电极同属池内件，
// 同样不进近似集：池体 + 水面这一层是准确的，逐台报警只会稀释真正的形状降级。

export const DEFAULT_CONVERSION_OPTIONS = Object.freeze({ layout: 'schematic', metersPerUnit: 0.01, elevation: 0, rack: 4, spacing: 3, name: 'Drawing conversion', defaultSizeByType: Object.freeze(Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, Object.freeze(value)]))), equipmentOverrides: Object.freeze({}), symbolMapping: SYMBOL_EQUIPMENT_TYPES })

const equipmentSchema = INDUSTRIAL_SCENE_SCHEMA.properties.equipment.items
const sizeSchema = { type: 'array', items: { type: 'number', minimum: 0.05, maximum: 200 }, minItems: 3, maxItems: 3 }
export const CONVERSION_OPTIONS_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    layout: { enum: ['schematic', 'plan'], default: 'schematic' },
    metersPerUnit: { type: 'number', exclusiveMinimum: 0, default: 0.01 },
    elevation: { type: 'number', minimum: -100, maximum: 500, default: 0 },
    rack: { type: 'number', minimum: -100, maximum: 200, default: 4 },
    spacing: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 3 },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    defaultSizeByType: { type: 'object', additionalProperties: false, properties: Object.fromEntries(EQUIPMENT_TYPES.map(type => [type, sizeSchema])) },
    // 图元 → 设备族：只允许 DSL 里真实存在的族，避免宿主/模型把拼错的类型传进来后静默降级。
    symbolMapping: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.keys(SYMBOL_EQUIPMENT_TYPES).map(code => [code, { enum: EQUIPMENT_TYPES }])) },
    equipmentOverrides: { type: 'object', additionalProperties: { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries({ ...equipmentSchema.properties, size: sizeSchema }).filter(([key]) => key !== 'id')) } }
  }
}
const idPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const bindingPattern = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
function requireValue(condition, message) {
  if (!condition) { throw new Error(`drawing-conversion: ${message}`) }
}
function finite(value, min, max) { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max }
function validateOptions(input) {
  requireValue(record(input), 'options must be an object')
  requireValue(Object.keys(input).every(key => key in CONVERSION_OPTIONS_SCHEMA.properties), 'unknown option')
  const options = {
    ...DEFAULT_CONVERSION_OPTIONS,
    ...input,
    defaultSizeByType: { ...sizes, ...input.defaultSizeByType },
    symbolMapping: { ...SYMBOL_EQUIPMENT_TYPES, ...input.symbolMapping }
  }
  requireValue(['schematic', 'plan'].includes(options.layout), 'invalid layout')
  requireValue(finite(options.metersPerUnit, Number.MIN_VALUE, Number.MAX_VALUE), 'metersPerUnit must be positive')
  requireValue(finite(options.spacing, Number.MIN_VALUE, 1000), 'spacing must be positive and <= 1000')
  requireValue(finite(options.elevation, -100, 500) && finite(options.rack, -100, 200), 'invalid elevation/rack')
  requireValue(record(options.equipmentOverrides), 'equipmentOverrides must be an object')
  requireValue(input.defaultSizeByType === undefined || record(input.defaultSizeByType), 'defaultSizeByType must be an object')
  const mapping = input.symbolMapping ?? {}
  requireValue(record(mapping), 'symbolMapping must be an object')
  // 只校验调用方显式传入的那几条：默认表是模块自带的，写错应当在开发期就暴露，
  // 而不是让运行时静默降级成「不支持该图元」。
  for (const [code, type] of Object.entries(mapping)) {
    requireValue(EQUIPMENT_TYPES.includes(type), `invalid symbol mapping: ${code} → ${type}`)
  }
  // 显式传入的键单独记下来：它们压过图元库自己的 `equipmentType` 声明，
  // 而模块自带的默认映射只做兜底。否则界面上的映射面板改了也不生效（内置图元全被声明吃掉）。
  options.symbolMappingExplicit = new Set(Object.keys(mapping))
  for (const [type, size] of Object.entries(options.defaultSizeByType)) {
    requireValue(EQUIPMENT_TYPES.includes(type) && Array.isArray(size) && size.length === 3 && size.every(n => finite(n, 0.05, 200)), `invalid default size: ${type}`)
  }
  return options
}
function bindingFor(item, definition, warnings) {
  if (!item.binding) { return {} }
  const targets = (definition?.signals ?? []).filter(signal => ['level', 'running', 'state'].includes(signal))
  const variable = item.binding.variableId
  if (typeof variable === 'string' && bindingPattern.test(variable) && targets.length === 1 && !item.binding.api && !item.binding.deviceId && !item.binding.key) {
    return { [targets[0]]: variable }
  }
  warnings.push(`${item.id}: 绑定无法唯一映射，请用 equipmentOverrides.binding 显式指定`)
  return {}
}
// 端口语义优先取图元库自己的声明（medium / direction / mechanical）；
// 只有自定义图元没写声明时才按设备族兜底，并把「哪几台在兜底」汇总成一条说明 ——
// 逐台各报一条会把真正的缺陷（未转换的设备、未转换的连线）淹掉。
const PORT_ID_DIRECTIONS = { in: 'in', inlet: 'in', suction: 'in', out: 'out', outlet: 'out', discharge: 'out' }
function portsFor(item, definition, type, size, options, notes) {
  const override = options.equipmentOverrides[item.id]
  if (override?.ports) { return structuredClone(override.ports) }
  if (!definition?.ports?.length) { return [] }
  const declared = definition.ports.filter((port) => port.medium !== undefined || port.direction !== undefined || port.mechanical === true)
  // 全部端口都声明了机械连接（电机出轴）：不生成工艺端口，也没什么可推断的。
  if (declared.length === definition.ports.length && declared.every((port) => port.mechanical === true)) {
    notes.mechanicalOnly.push(item.id)
    return []
  }
  const fallbackMedium = type === 'blower' ? 'air' : 'process'
  const ports = []
  for (const port of definition.ports) {
    if (port.mechanical === true) {
      notes.mechanicalOnly.push(item.id)
      continue
    }
    if (port.medium === undefined) { notes.mediumAssumed.push(`${item.id}.${port.id}`) }
    if (port.direction === undefined) { notes.directionAssumed.push(`${item.id}.${port.id}`) }
    ports.push({
      id: port.id,
      medium: port.medium ?? fallbackMedium,
      direction: port.direction ?? PORT_ID_DIRECTIONS[port.id] ?? 'both',
      at: [(port.x / definition.width - 0.5) * size[0], 0, (port.y / definition.height - 0.5) * size[2]],
      diameter: 0.15
    })
  }
  return ports
}

// 拆出来的端口 id 仍要满足 DSL 的 ID_PATTERN（字母开头、<=64），且不能和已有端口撞名。
function uniquePortId(ports, base) {
  const taken = new Set(ports.map((port) => port.id))
  const stem = base.slice(0, 60)
  let candidate = stem
  let index = 2
  while (taken.has(candidate)) { candidate = `${stem}-${index}`; index += 1 }
  return candidate
}

// 电机没有工艺端口，但「缺端口」和「名字写错」是两回事，必须分别说清楚。
function portMissingReason(equipment, portId) {
  return equipment.type === 'motor'
    ? `设备 ${equipment.id} 是电机，只有机械出轴，没有工艺端口可接`
    : `设备 ${equipment.id} 没有端口 ${portId}`
}

// 图纸只读转换；任何无法表达的图元、绑定和连接都在报告中逐项说明。
export function drawingToIndustrial(scene, catalog, input = {}) {
  const options = validateOptions(input)
  requireValue(record(scene) && scene.version === 1 && Array.isArray(scene.nodes) && Array.isArray(scene.connections) && (scene.shapes === undefined || Array.isArray(scene.shapes)), 'invalid drawing scene')
  requireValue(Array.isArray(catalog), 'catalog must be an array')
  const warnings = []
  const sources = Object.create(null)
  const definitions = new Map(catalog.map(item => [item.code, item]))
  const items = [...scene.nodes, ...(scene.shapes ?? [])]
  const ids = new Set()
  for (const item of [...items, ...scene.connections]) {
    requireValue(record(item) && typeof item.id === 'string' && idPattern.test(item.id) && !ids.has(item.id), `invalid/duplicate id: ${item?.id}`)
    ids.add(item.id)
  }
  for (const [id, override] of Object.entries(options.equipmentOverrides)) {
    requireValue(items.some(item => item.id === id), `override references missing item: ${id}`)
    requireValue(record(override) && Object.keys(override).every(key => key !== 'id' && key in equipmentSchema.properties), `invalid override: ${id}`)
  }
  const equipment = []
  const notes = { mediumAssumed: [], directionAssumed: [], mechanicalOnly: [] }
  for (const item of items) {
    const override = options.equipmentOverrides[item.id] ?? {}
    const definition = definitions.get(item.symbol)
    // 优先级：设备级显式覆盖 > 调用方显式给的映射 > 图元库自身的设备族声明 > 默认映射表兜底。
    // 「显式 vs 默认」必须分开：默认表随模块发布，不能让一次 `symbolMapping` 覆盖
    // 把内置图元的声明顶掉；但用户在界面上选了别的设备族时，必须真的生效。
    const explicit = item.symbol && options.symbolMappingExplicit.has(item.symbol)
    const type =
      override.type ??
      (explicit ? options.symbolMapping[item.symbol] : undefined) ??
      definition?.equipmentType ??
      (item.symbol && options.symbolMapping[item.symbol])
    if (!type || (!definition && !override.type)) {
      warnings.push(`${item.id}: 不支持的图元 ${item.symbol ?? `shape ${item.kind}`}（该图元没有默认设备族），需用 equipmentOverrides.type 指定设备类型`)
      continue
    }
    requireValue(EQUIPMENT_TYPES.includes(type), `invalid equipment type: ${item.id}`)
    requireValue(finite(item.x, -1e9, 1e9) && finite(item.y, -1e9, 1e9), `invalid coordinates: ${item.id}`)
    const size = override.size ?? options.defaultSizeByType[type]
    requireValue(Array.isArray(size) && size.length === 3 && size.every(n => finite(n, 0.05, 200)), `invalid size: ${item.id}`)
    const scale = item.scale ?? 1
    requireValue(finite(scale, Number.MIN_VALUE, 1e6), `invalid scale: ${item.id}`)
    const width = definition?.width ?? item.width ?? 0
    const height = definition?.height ?? item.height ?? 0
    const center = [(item.x + width * scale / 2) * options.metersPerUnit, (item.y + height * scale / 2) * options.metersPerUnit]
    const position = override.position ?? [center[0], options.elevation + size[1] / 2, center[1]]
    equipment.push({ id: item.id, type, label: item.label ?? item.text ?? item.id, tag: '', position, rotation: -(item.rotation ?? 0), size, params: {}, binding: override.binding ?? bindingFor(item, definition, warnings), ports: portsFor(item, definition, type, size, options, notes), ...structuredClone(override) })
    sources[item.id] = item.id
    // 近似清单只放「3D 侧没有对应族、借了别的族」的图元：用户看出形体不对时，
    // 要能在这里找到原因，而不是以为转换丢了设备。
    if (APPROXIMATED_SYMBOLS.has(item.symbol)) {
      warnings.push(`${item.id}: ${item.symbol} 暂用 ${type} 设备族近似表达`)
    }
    if (item.hidden || item.visibleWhen || item.animations || item.eventBindings?.length) {
      warnings.push(`${item.id}: 可见性、动画与交互规则未迁移`)
    }
  }
  requireValue(equipment.length > 0, 'no supported equipment')
  if (notes.mediumAssumed.length) {
    warnings.push(`${notes.mediumAssumed.join('、')}: 图元没有声明端口介质，已按设备类型兜底（风机 air、其余 process）；与真实工艺不符时请在图元里声明 medium 或用 equipmentOverrides.ports 指定`)
  }
  if (notes.directionAssumed.length) {
    warnings.push(`${notes.directionAssumed.join('、')}: 图元没有声明端口方向，已按端口名推断（in/out 之外的按双向）；连线方向仍以流出处（起点）为准`)
  }
  if (notes.mechanicalOnly.length) {
    warnings.push(`${notes.mechanicalOnly.join('、')}: 电机出轴是机械连接，不生成工艺端口（需要接口请用 equipmentOverrides.ports）`)
  }
  if (options.layout === 'schematic') {
    warnings.push('示意布局按输入顺序排成网格并使用名义尺寸，不是实测厂区布置')
    const columns = Math.ceil(Math.sqrt(equipment.length))
    const pitch = Math.max(...equipment.map(item => Math.max(...item.size))) + options.spacing
    equipment.forEach((item, index) => {
      if (!options.equipmentOverrides[item.id]?.position) { item.position = [(index % columns - (columns - 1) / 2) * pitch, item.position[1], (Math.floor(index / columns) - (Math.ceil(equipment.length / columns) - 1) / 2) * pitch] }
    })
  } else {
    warnings.push('平面布局只缩放图元中心，设备尺寸仍取名义值（除非显式覆盖）')
    const free = equipment.filter(item => !options.equipmentOverrides[item.id]?.position)
    const centerX = free.length ? (Math.min(...free.map(item => item.position[0])) + Math.max(...free.map(item => item.position[0]))) / 2 : 0
    const centerZ = free.length ? (Math.min(...free.map(item => item.position[2])) + Math.max(...free.map(item => item.position[2]))) / 2 : 0
    for (const item of free) { item.position = [item.position[0] - centerX, item.position[1], item.position[2] - centerZ] }
  }
  const byId = new Map(equipment.map(item => [item.id, item]))
  // 只有 equipmentOverrides.ports 才是「用户声明的介质」；其余是 catalog 没有介质数据时的推断值。
  const explicitIds = new Set(Object.entries(options.equipmentOverrides).filter(([, value]) => value?.ports).map(([id]) => id))
  // 第一遍：判定每条连接能否转换并定出介质，不碰端口 —— 端口是逐口的，一条线不能随手改整台设备的口。
  const accepted = []
  for (const connection of scene.connections) {
    const fromNode = connection.from?.node
    const toNode = connection.to?.node
    const fromEquipment = byId.get(fromNode)
    const toEquipment = byId.get(toNode)
    const from = fromEquipment?.ports.find((port) => port.id === connection.from?.port)
    const to = toEquipment?.ports.find((port) => port.id === connection.to?.port)
    // 每条丢弃的连接只给一个原因：用户要知道该改哪一侧，而不是在五种可能性里猜。
    const reason =
      !fromEquipment ? `缺少设备 ${fromNode}`
        : !from ? portMissingReason(fromEquipment, connection.from?.port)
          : !toEquipment ? `缺少设备 ${toNode}`
            : !to ? portMissingReason(toEquipment, connection.to?.port)
              : fromNode === toNode && connection.from.port === connection.to.port ? '自环（起点与终点是同一端口）'
                : from.direction === 'in' ? `起点端口 ${from.id} 方向是 in，只能作终点；请改用 out 或 both 端口`
                  : to.direction === 'out' ? `终点端口 ${to.id} 方向是 out，只能作起点；请改用 in 或 both 端口`
                    : ''
    if (reason) {
      warnings.push(`${connection.id}: 连接未转换：${reason}`)
      continue
    }
    const fromExplicit = explicitIds.has(fromNode)
    const toExplicit = explicitIds.has(toNode)
    // 介质冲突只在两侧都显式声明时才算真冲突。catalog 没有介质数据，本模块的推断值之间不一致
    // 只说明默认值不同，不能拿它否决用户画出的拓扑 —— 否则「曝气风机 → 曝气池」这类最常见的
    // 水处理连线永远转不出管线，而用户看到的原因会指向一张他并没有写错介质的图纸。
    if (fromExplicit && toExplicit && from.medium !== to.medium) {
      warnings.push(`${connection.id}: 连接未转换：介质不一致：${fromNode}.${from.id} 是 ${from.medium}，${toNode}.${to.id} 是 ${to.medium}`)
      continue
    }
    // 显式声明优先；两侧都是推断时以流出处（起点）为准。
    accepted.push({ connection, fromNode, toNode, from, to, medium: fromExplicit || !toExplicit ? from.medium : to.medium })
  }
  // 第二遍：收敛端口介质。DSL 的每个端口只有一个 medium，一个口接了两路不同介质时只能拆口，
  // 不能挑一个丢掉另一条线 —— 那是静默丢用户拓扑。
  const portKey = (equipmentId, portId) => `${equipmentId}\u0000${portId}`
  const mediaByPort = new Map()
  for (const item of accepted) {
    for (const [equipmentId, port] of [[item.fromNode, item.from], [item.toNode, item.to]]) {
      const key = portKey(equipmentId, port.id)
      const media = mediaByPort.get(key) ?? []
      if (!media.includes(item.medium)) { media.push(item.medium) }
      mediaByPort.set(key, media)
    }
  }
  const portIdFor = new Map()
  const splitNotes = []
  for (const item of equipment) {
    const explicit = explicitIds.has(item.id)
    for (const port of [...item.ports]) {
      const media = mediaByPort.get(portKey(item.id, port.id)) ?? []
      if (!media.length) { continue }
      if (explicit) {
        portIdFor.set(`${portKey(item.id, port.id)}\u0000${port.medium}`, port.id)
        continue
      }
      portIdFor.set(`${portKey(item.id, port.id)}\u0000${media[0]}`, port.id)
      port.medium = media[0]
      if (media.length > 1) {
        const created = [port.id]
        for (const medium of media.slice(1)) {
          const id = uniquePortId(item.ports, `${port.id}-${medium.replace(/[^A-Za-z0-9_-]/g, '-')}`)
          item.ports.push({ ...port, id, medium, at: [...port.at] })
          portIdFor.set(`${portKey(item.id, port.id)}\u0000${medium}`, id)
          created.push(`${id}(${medium})`)
        }
        splitNotes.push(`${item.id}.${port.id}: 同时接了 ${media.join(' 与 ')}，图元库只有这一个接口，已按介质拆分为 ${created.join('、')}`)
      }
    }
  }
  const pipelines = []
  for (const item of accepted) {
    const from = portIdFor.get(`${portKey(item.fromNode, item.from.id)}\u0000${item.medium}`)
    const to = portIdFor.get(`${portKey(item.toNode, item.to.id)}\u0000${item.medium}`)
    // 理论上不会缺；缺了就是上面的拆口逻辑漏了一种组合，明确报错而不是写进一份坏文档。
    requireValue(from !== undefined && to !== undefined, `unresolved port for connection: ${item.connection.id}`)
    pipelines.push({ id: item.connection.id, medium: item.medium, label: '', diameter: Math.min(item.from.diameter, item.to.diameter), from: { equipment: item.fromNode, port: from }, to: { equipment: item.toNode, port: to }, waypoints: [], rack: options.rack })
    sources[item.connection.id] = item.connection.id
  }
  warnings.push(...splitNotes)
  const mediaIds = new Set(['process', ...equipment.flatMap(item => item.ports.map(port => port.medium))])
  const document = validateIndustrialScene({ dsl: 'industrial-scene', version: 1, name: options.name, site: { width: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[0]) + Math.max(...item.size) + 4)), depth: Math.max(10, ...equipment.map(item => 2 * Math.abs(item.position[2]) + Math.max(...item.size) + 4)), grid: true }, levels: [{ id: 'ground', name: 'Ground', elevation: options.elevation }, { id: 'rack', name: 'Pipe rack', elevation: options.rack }], media: [...mediaIds].map(id => ({ id, name: id, color: id === 'air' ? '#c9a227' : '#2f7fb5' })), equipment, pipelines })
  return { document, warnings, sources }
}

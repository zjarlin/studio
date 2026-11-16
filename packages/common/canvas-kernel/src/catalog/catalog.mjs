// 工业图元采用 128 × 128 的统一坐标；路径同时供画布、缩略图和 SVG 导出消费。
// 图元取色随主题（深色 / 白天）变化，取值与说明在 ../theme/canvas-theme.mjs。
import * as htmlSymbolModule from '../template/html-symbol.mjs'
import { normalizeChartSpec } from '../template/chart-symbol.mjs'
import { validateSourcePackage } from '../template/source-package.mjs'
import { compositionJson, validateComposition, validateAssetVersion, validateCompositionPorts } from '../composition/definition.mjs'
const path = (id, d, fill = 'none', stroke = 'outline', strokeWidth = 2) => ({
  id,
  d,
  fill,
  stroke,
  strokeWidth
})
const text = (id, value, x = 64, y = 70) => ({
  id,
  text: value,
  x,
  y,
  fontSize: 19,
  fill: 'outline'
})
// 端口锚点 + 工艺语义。2D 图元只画锚点，介质与流向属于「图元自身声明」，
// 不能留给 3D 转换层按设备类型去猜（猜出来的介质会否掉用户真实画出的连线）。
//   medium    过程介质 id（如 process / air）；声明了才允许直接生成 3D 工艺端口
//   direction in / out / both（默认 both）
//   mechanical 机械连接（如电机出轴），明确不生成工艺端口
// 三者都没有 = 未声明，只有自定义图元才会这样，转换时按设备族推断并汇总告警。
const port = (id, x, y, semantics) => ({ id, x, y, ...semantics })
const processFlow = [
  port('in', 8, 64, { medium: 'process', direction: 'in' }),
  port('out', 120, 64, { medium: 'process', direction: 'out' })
]
// 阀门不改变流向语义：两端都可进出，声明 both 比按名字硬猜 in/out 更符合实物。
const processEither = [
  port('in', 8, 64, { medium: 'process', direction: 'both' }),
  port('out', 120, 64, { medium: 'process', direction: 'both' })
]
const airFlow = [
  port('in', 8, 64, { medium: 'air', direction: 'in' }),
  port('out', 120, 64, { medium: 'air', direction: 'out' })
]
const fourWay = [...processEither, port('top', 64, 8, { medium: 'process', direction: 'both' }), port('bottom', 64, 120, { medium: 'process', direction: 'both' })]
const flanges = [
  path('inlet', 'M 8 56 H 24 V 72 H 8 M 12 52 V 76'),
  path('outlet', 'M 104 56 H 120 V 72 H 104 M 116 52 V 76')
]
const feet = path('feet', 'M 40 94 V 108 H 30 M 88 94 V 108 H 98 M 24 110 H 104')
const circle = 'M 96 64 A 32 32 0 1 1 32 64 A 32 32 0 1 1 96 64 Z'

const symbol = (code, category, parts, ports = processFlow, signals = ['running', 'alarm']) => ({
  code,
  category,
  width: 128,
  height: 128,
  parts,
  ports: ports.map((item) => ({ ...item })),
  signals
})

const definitions = [
  symbol('centrifugal-pump', 'machines', [
    ...flanges,
    path('housing', circle, 'body'),
    feet,
    path('rotor', 'M 48 44 Q 79 39 85 64 Q 76 91 48 84 L 64 64 Z', 'accent', 'accent'),
    path('hub', 'M 71 64 A 7 7 0 1 1 57 64 A 7 7 0 1 1 71 64 Z', 'body')
  ], processFlow),
  symbol('gear-pump', 'machines', [
    ...flanges,
    path('housing', 'M 24 34 H 104 V 94 H 24 Z', 'body'),
    feet,
    path(
      'gear-a',
      'M 35 52 L 41 45 L 49 45 L 56 52 L 56 62 L 49 69 L 41 69 L 35 62 Z',
      'accentDim',
      'accent'
    ),
    path(
      'gear-b',
      'M 65 66 L 72 59 L 81 59 L 89 66 L 89 77 L 81 84 L 72 84 L 65 77 Z',
      'accentDim',
      'accent'
    ),
    path('shafts', 'M 41 57 H 50 M 45 53 V 62 M 72 71 H 82 M 77 66 V 77')
  ], processFlow),
  symbol(
    'motor',
    'machines',
    [
      path('shaft', 'M 100 56 H 120 V 72 H 100', 'accentDim', 'accent'),
      path('housing', 'M 24 34 H 94 Q 102 34 102 44 V 86 Q 102 96 94 96 H 24 Z', 'body'),
      path('cap', 'M 24 34 Q 10 64 24 96 M 16 44 V 84'),
      feet,
      path('fins', 'M 34 42 V 88 M 42 42 V 88 M 86 42 V 88 M 94 42 V 88', 'none', 'muted'),
      text('name', 'M')
    ],
    [port('shaft', 120, 64, { mechanical: true })]
  ),
  symbol('fan', 'machines', [
    path('housing', 'M 24 24 H 104 V 104 H 24 Z', 'body'),
    path('ring', 'M 100 64 A 36 36 0 1 1 28 64 A 36 36 0 1 1 100 64 Z'),
    path(
      'blades',
      'M 64 61 C 37 41 50 28 65 35 L 70 57 C 91 37 105 56 91 68 L 71 70 C 83 98 59 104 51 87 L 58 71 C 27 76 24 51 43 49 Z',
      'accentDim',
      'accent'
    ),
    path('hub', 'M 71 64 A 7 7 0 1 1 57 64 A 7 7 0 1 1 71 64 Z', 'accent')
  ], airFlow),
  symbol(
    'submersible-pump',
    'machines',
    [
      // 潜污泵是立式安装的：泵体浸在池内，出口在顶部接软管或导杆。
      path('body', 'M 38 30 H 90 V 96 Q 90 110 74 110 H 54 Q 38 110 38 96 Z', 'body'),
      path('ring', 'M 38 46 H 90', 'none', 'muted'),
      path('strainer', 'M 46 96 V 106 M 56 96 V 106 M 66 96 V 106 M 76 96 V 106', 'none', 'accent'),
      path('discharge', 'M 64 30 V 12', 'none', 'outline'),
      path('flange', 'M 50 12 H 78 M 50 6 H 78', 'none', 'muted'),
      path('handle', 'M 50 30 Q 64 14 78 30', 'none', 'accent'),
      path('impeller', 'M 71 68 A 7 7 0 1 1 57 68 A 7 7 0 1 1 71 68 Z', 'accentDim', 'accent')
    ],
    [
      // 吸入口在底部滤网处，出口在顶部立管：与实物安装姿态一致。
      port('in', 64, 120, { medium: 'process', direction: 'in' }),
      port('out', 64, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  symbol(
    'screw-pump',
    'machines',
    [
      // 单螺杆泵：长定子壳体 + 螺旋转子 + 下方驱动的电机。
      path('body', 'M 24 44 H 104 V 84 H 24 Z', 'body'),
      path('rotor', 'M 34 64 C 44 50 54 78 64 64 C 74 50 84 78 94 64', 'none', 'accent', 3),
      path('motor', 'M 46 84 H 82 V 106 H 46 Z', 'accentDim', 'accent'),
      path('coupling', 'M 64 84 V 78', 'none', 'accent'),
      path('base', 'M 30 106 H 98', 'none', 'muted'),
      path('inlet', 'M 8 64 H 24', 'none', 'outline'),
      path('outlet', 'M 104 64 H 120', 'none', 'outline'),
      path('flanges', 'M 12 58 V 70 M 116 58 V 70', 'none', 'muted')
    ],
    processFlow
  ),
  symbol(
    'dosing-pump',
    'machines',
    [
      // 隔膜计量泵：左侧电机减速箱 + 右侧计量头，顶部手轮调冲程。
      path('body', 'M 24 42 H 84 V 86 H 24 Z', 'body'),
      path('fins', 'M 32 52 V 76 M 40 52 V 76 M 48 52 V 76', 'none', 'muted'),
      path('head', 'M 84 48 H 106 V 80 H 84 Z', 'accentDim', 'accent'),
      path('diaphragm', 'M 92 54 Q 100 64 92 74', 'none', 'accent'),
      path('knob', 'M 54 42 V 28 M 46 28 H 62', 'none', 'accent'),
      path('pipe-in', 'M 8 64 H 24', 'none', 'outline'),
      path('pipe-out', 'M 106 64 H 120', 'none', 'outline'),
      path('flanges', 'M 12 58 V 70 M 116 58 V 70', 'none', 'muted')
    ],
    processFlow
  ),
  symbol(
    'roots-blower',
    'machines',
    [
      // 罗茨鼓风机：机壳内一对三叶转子，进风在下、出风在上。
      path('body', 'M 24 32 H 100 V 94 H 24 Z', 'body'),
      path(
        'rotor-a',
        'M 44 63 A 11 11 0 1 1 66 63 A 11 11 0 1 1 44 63 Z M 55 52 V 74 M 46 58 L 64 68 M 46 68 L 64 58',
        'accentDim',
        'accent'
      ),
      path(
        'rotor-b',
        'M 68 63 A 11 11 0 1 1 90 63 A 11 11 0 1 1 68 63 Z M 79 52 V 74 M 70 58 L 88 68 M 70 68 L 88 58',
        'accentDim',
        'accent'
      ),
      path('motor', 'M 100 52 H 116 V 74 H 100 Z', 'accentDim', 'accent'),
      path('inlet', 'M 40 94 V 120', 'none', 'outline'),
      path('outlet', 'M 88 32 V 8', 'none', 'outline'),
      path('flanges', 'M 32 114 H 48 M 80 14 H 96', 'none', 'muted')
    ],
    [
      // 罗茨鼓风机进气在下、排气在上：端口必须跟着接口画，不能沿用左右穿流的默认。
      port('in', 40, 120, { medium: 'air', direction: 'in' }),
      port('out', 88, 8, { medium: 'air', direction: 'out' })
    ]
  ),
  symbol('gate-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('gate', 'M 64 64 V 24 M 44 24 H 84 M 44 20 V 28 M 84 20 V 28', 'none', 'accent', 3)
  ], processEither),
  symbol('control-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('stem', 'M 64 64 V 30', 'none', 'accent'),
    path('actuator', 'M 40 30 A 24 20 0 0 1 88 30 Z', 'accentDim', 'accent')
  ], processEither),
  symbol('check-valve', 'valves', [
    ...flanges,
    path('body', 'M 24 40 H 104 V 88 H 24 Z', 'body'),
    path('gate', 'M 42 44 L 79 81 M 81 45 V 81', 'none', 'accent', 3),
    path('direction', 'M 48 108 H 84 M 76 102 L 84 108 L 76 114', 'none', 'muted')
  ], processFlow),
  symbol('solenoid-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('stem', 'M 64 64 V 32'),
    path('solenoid', 'M 49 10 H 79 V 34 H 49 Z M 49 34 L 79 10', 'accentDim', 'accent')
  ], processEither),
  symbol('butterfly-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    // 蝶板画成穿阀体的斜盘，阀杆与手柄在上方：与闸阀的「闸板+丝杠」区分开。
    path('disc', 'M 54 46 L 74 82', 'none', 'accentDim', 5),
    path('shaft', 'M 64 46 V 28'),
    path('lever', 'M 44 28 H 84 V 36 H 44 Z', 'accentDim', 'accent')
  ], processEither),
  symbol('ball-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('ball', 'M 76 64 A 12 12 0 1 1 52 64 A 12 12 0 1 1 76 64 Z', 'accentDim', 'accent'),
    // 球体中间的直通孔：球阀的「开」就是这条孔对准管轴。
    path('bore', 'M 52 64 H 76', 'none', 'body', 4),
    path('stem', 'M 64 52 V 30'),
    path('lever', 'M 42 30 H 86 V 38 H 42 Z', 'accentDim', 'accent')
  ], processEither),
  symbol('globe-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('seat', 'M 78 64 A 14 14 0 1 1 50 64 A 14 14 0 1 1 78 64 Z', 'none', 'accent'),
    path('stem', 'M 64 50 V 32'),
    path('wheel', 'M 40 30 Q 64 16 88 30 M 64 30 V 22', 'none', 'accent', 3)
  ], processEither),
  symbol(
    'safety-valve',
    'valves',
    [
      // 安全阀是竖直安装的泄压口：进口在下、出口朝上，介质不会被画成左右穿流。
      path('inlet', 'M 64 120 V 98'),
      path('body', 'M 42 46 L 86 98 L 86 46 L 42 98 Z', 'body'),
      path('outlet', 'M 64 46 V 8'),
      path('spring', 'M 54 34 H 74 M 54 27 H 74 M 54 20 H 74 M 54 13 H 74', 'none', 'accent'),
      path('flange', 'M 52 112 H 76 M 52 8 H 76', 'none', 'muted')
    ],
    [
      port('in', 64, 120, { medium: 'process', direction: 'in' }),
      port('out', 64, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  symbol('pressure-reducing-valve', 'valves', [
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('stem', 'M 64 64 V 40'),
    path('bonnet', 'M 44 40 H 84 V 30 H 44 Z', 'accentDim', 'accent'),
    path('adjust', 'M 64 30 V 16 M 56 16 H 72', 'none', 'accent'),
    // 箭头标出减压方向：与调节阀同形不同义，靠这条箭头区分。
    path('arrow', 'M 36 102 H 92 M 84 96 L 92 102 L 84 108', 'none', 'muted')
  ], processEither),
  symbol(
    'foot-valve',
    'valves',
    [
      path('pipe', 'M 64 8 V 36'),
      path('body', 'M 46 36 H 82 V 96 L 64 112 L 46 96 Z', 'body'),
      path('screen', 'M 50 52 H 78 M 50 62 H 78 M 50 72 H 78 M 50 82 H 78', 'none', 'accent'),
      path('flange', 'M 52 8 H 76', 'none', 'muted')
    ],
    [
      // 底阀装在吸水管末端：水从底部滤网进、往上出，方向与泵吸入口一致。
      port('in', 64, 120, { medium: 'process', direction: 'in' }),
      port('out', 64, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  symbol(
    'vertical-tank',
    'vessels',
    [
      path('body', 'M 28 26 C 28 10 100 10 100 26 V 98 C 100 114 28 114 28 98 Z', 'body'),
      path(
        'liquid',
        'M 32 65 Q 48 58 64 65 T 96 65 V 96 C 96 107 32 107 32 96 Z',
        'accentDim',
        'none'
      ),
      path('cap', 'M 28 26 C 28 42 100 42 100 26 M 28 98 C 28 82 100 82 100 98', 'none', 'muted'),
      path('ports', 'M 8 64 H 28 M 100 64 H 120'),
      path(
        'level',
        'M 84 45 H 91 M 84 55 H 91 M 84 65 H 91 M 84 75 H 91 M 84 85 H 91',
        'none',
        'accent'
      )
    ],
    processFlow,
    ['level', 'alarm']
  ),
  symbol(
    'horizontal-tank',
    'vessels',
    [
      path('body', 'M 32 32 H 96 C 126 32 126 96 96 96 H 32 C 2 96 2 32 32 32 Z', 'body'),
      path('liquid', 'M 16 68 H 112 Q 108 92 94 92 H 34 Q 20 92 16 68 Z', 'accentDim', 'none'),
      path('seams', 'M 34 32 C 18 44 18 84 34 96 M 94 32 C 110 44 110 84 94 96', 'none', 'muted'),
      path('feet', 'M 36 96 V 110 H 48 V 96 M 80 96 V 110 H 92 V 96'),
      path('ports', 'M 8 64 H 14 M 114 64 H 120')
    ],
    processFlow,
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'reactor',
    'vessels',
    [
      path('body', 'M 28 40 Q 64 18 100 40 V 94 Q 64 118 28 94 Z', 'body'),
      path('jacket', 'M 22 48 V 98 Q 64 126 106 98 V 48', 'none', 'muted'),
      path('liquid', 'M 32 74 Q 48 68 64 74 T 96 74 V 91 Q 64 112 32 91 Z', 'accentDim', 'none'),
      path('motor', 'M 54 8 H 74 V 28 H 54 Z', 'body', 'accent'),
      path('agitator', 'M 64 28 V 96 M 44 80 L 84 88 M 44 88 L 84 80', 'none', 'accent', 3),
      path('ports', 'M 8 64 H 28 M 100 64 H 120')
    ],
    processFlow,
    ['running', 'temperature', 'level', 'alarm']
  ),
  symbol(
    'pressure-vessel',
    'vessels',
    [
      path('body', 'M 36 36 C 36 6 92 6 92 36 V 94 C 92 118 36 118 36 94 Z', 'body'),
      path('bands', 'M 36 40 H 92 M 36 88 H 92', 'none', 'muted'),
      path('stand', 'M 42 107 V 119 M 86 107 V 119 M 34 120 H 94'),
      path('ports', 'M 8 64 H 36 M 92 64 H 120'),
      text('pressure', 'P')
    ],
    processFlow,
    ['pressure', 'alarm']
  ),
  symbol(
    'filter',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 28 H 104 V 100 H 24 Z', 'body'),
      path(
        'media',
        'M 36 34 L 44 94 L 52 34 L 60 94 L 68 34 L 76 94 L 84 34 L 92 94',
        'none',
        'accent'
      ),
      path('drain', 'M 64 100 V 118 M 55 116 H 73')
    ],
    processFlow,
    ['pressure', 'alarm']
  ),
  symbol(
    'heat-exchanger',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 32 H 104 V 96 H 24 Z', 'body'),
      path('coil', 'M 32 80 L 44 46 L 56 82 L 68 46 L 80 82 L 94 48', 'none', 'accent', 3),
      path('secondary', 'M 44 32 V 10 M 84 96 V 118 M 38 12 H 50 M 78 116 H 90', 'none', 'warm')
    ],
    [
      // 壳程：左右两端；管程：顶部进冷媒、底部出热媒 —— 与 3D 换热器的接管位置一一对应。
      port('in', 8, 64, { medium: 'process', direction: 'in' }),
      port('out', 120, 64, { medium: 'process', direction: 'out' }),
      port('cold', 44, 8, { medium: 'process', direction: 'in' }),
      port('hot', 84, 120, { medium: 'process', direction: 'out' })
    ],
    ['temperature', 'alarm']
  ),
  symbol(
    'cooling-tower',
    'treatment',
    [
      path('body', 'M 40 24 H 88 Q 78 68 108 104 H 20 Q 50 68 40 24 Z', 'body'),
      path('fill', 'M 38 72 H 90 M 34 80 H 94 M 30 88 H 98', 'none', 'accent'),
      path('fan', 'M 40 24 Q 64 38 88 24 M 64 24 V 12 M 47 13 H 81', 'none', 'accent'),
      path('ports', 'M 8 64 H 38 M 90 64 H 120 M 28 104 V 114 M 100 104 V 114')
    ],
    processFlow,
    ['running', 'temperature', 'alarm']
  ),
  symbol(
    'compressor',
    'treatment',
    [
      ...flanges,
      path('body', 'M 24 30 L 104 46 V 82 L 24 98 Z', 'body'),
      path('rotor', 'M 42 50 L 78 64 L 42 78 Z', 'accentDim', 'accent'),
      path('stand', 'M 44 94 V 111 M 84 86 V 111 M 32 112 H 96')
    ],
    airFlow,
    ['running', 'pressure', 'alarm']
  ),
  symbol(
    'rectangular-basin',
    'treatment',
    [
      // 矩形池按立面画：池壁 + 水面 + 内部导流隔板，进水在左、出水在右。
      path('shell', 'M 20 36 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 36 H 114', 'none', 'outline', 3),
      path('water', 'M 24 56 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('baffles', 'M 48 56 V 100 M 76 56 V 100', 'none', 'muted'),
      path('weir', 'M 98 44 H 106 V 56', 'none', 'outline'),
      path('stubs', 'M 8 64 H 20 M 108 64 H 120'),
      path('base', 'M 16 104 H 112', 'none', 'muted')
    ],
    processFlow,
    ['level', 'alarm']
  ),
  symbol(
    'circular-basin',
    'treatment',
    [
      // 圆池按立面画：池壁、水面、横跨池顶的走道与中心竖轴。
      path('shell', 'M 24 44 V 100 Q 24 112 44 112 H 84 Q 104 112 104 100 V 44 Z', 'body'),
      path('rim-back', 'M 24 44 A 40 7 0 0 0 104 44', 'none', 'muted'),
      path('rim-front', 'M 24 44 A 40 7 0 0 1 104 44', 'none', 'outline', 3),
      path('water', 'M 28 66 H 100 V 100 Q 100 107 64 107 Q 28 107 28 100 Z', 'accentDim', 'none'),
      path('bridge', 'M 14 38 H 114', 'none', 'outline', 3),
      path('rail', 'M 14 30 H 114', 'none', 'muted'),
      path('shaft', 'M 64 38 V 98', 'none', 'accent'),
      path('arm', 'M 38 96 H 90', 'none', 'accent', 3),
      path('stubs', 'M 8 64 H 24 M 104 64 H 120 M 64 107 V 120', 'none', 'outline')
    ],
    [...processFlow, port('sludge', 64, 120, { medium: 'sludge', direction: 'out' })],
    ['level', 'alarm']
  ),
  symbol(
    'clarifier',
    'treatment',
    [
      // 二沉池按俯视画：外壁、出水堰、水面、中心导流筒与进出水方向，与立面的圆池区分。
      path('wall', 'M 112 64 A 48 48 0 1 1 16 64 A 48 48 0 1 1 112 64 Z', 'body'),
      path('weir', 'M 106 64 A 42 42 0 1 1 22 64 A 42 42 0 1 1 106 64 Z', 'none', 'muted'),
      path('water', 'M 98 64 A 34 34 0 1 1 30 64 A 34 34 0 1 1 98 64 Z', 'accentDim', 'none'),
      path('bridge', 'M 12 64 H 116', 'none', 'outline', 3),
      path('center', 'M 72 64 A 8 8 0 1 1 56 64 A 8 8 0 1 1 72 64 Z', 'body', 'accent'),
      path('scraper', 'M 64 40 L 92 40 M 64 88 L 36 88', 'none', 'accent', 3),
      path('feed', 'M 64 4 V 30', 'none', 'outline'),
      path('stub-out', 'M 106 88 H 120', 'none', 'outline'),
      path('stub-sludge', 'M 64 112 V 120', 'none', 'outline')
    ],
    [
      port('in', 64, 8, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 88, { medium: 'process', direction: 'out' }),
      port('sludge', 64, 120, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'aeration-basin',
    'treatment',
    [
      // 好氧池：水面下铺曝气干管与支管，气泡表示正在曝气。
      path('shell', 'M 20 36 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 36 H 114', 'none', 'outline', 3),
      path('water', 'M 24 56 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('header', 'M 32 96 H 96', 'none', 'accent', 3),
      path('drops', 'M 40 90 V 96 M 56 90 V 96 M 72 90 V 96 M 88 90 V 96', 'none', 'accent'),
      path('bubbles', 'M 47 82 A 3 3 0 1 1 41 82 A 3 3 0 1 1 47 82 Z M 63 76 A 3 3 0 1 1 57 76 A 3 3 0 1 1 63 76 Z M 79 82 A 3 3 0 1 1 73 82 A 3 3 0 1 1 79 82 Z', 'none', 'body'),
      path('air', 'M 8 96 H 32', 'none', 'outline'),
      path('stubs', 'M 8 64 H 20 M 108 64 H 120')
    ],
    [...processFlow, port('air', 8, 96, { medium: 'air', direction: 'in' })],
    ['level', 'alarm']
  ),
  symbol(
    'membrane-bioreactor',
    'treatment',
    [
      // 膜生物反应器：池内三组帘式膜组件，顶部产水集管、底部曝气擦洗。
      path('shell', 'M 20 32 H 108 V 106 H 20 Z', 'body'),
      path('rim', 'M 14 32 H 114', 'none', 'outline', 3),
      path('water', 'M 24 50 H 104 V 102 H 24 Z', 'accentDim', 'none'),
      path('cassette-a', 'M 34 56 H 50 V 96 H 34 Z', 'body', 'accent'),
      path('cassette-b', 'M 58 56 H 74 V 96 H 58 Z', 'body', 'accent'),
      path('cassette-c', 'M 82 56 H 98 V 96 H 82 Z', 'body', 'accent'),
      path('permeate', 'M 34 46 H 98 M 98 46 V 40', 'none', 'accent', 3),
      path('scour', 'M 30 100 H 102', 'none', 'accent'),
      path('stubs', 'M 8 64 H 20 M 104 40 H 120 M 8 100 H 30'),
      path('sludge', 'M 64 106 V 120', 'none', 'outline')
    ],
    [
      port('in', 8, 64, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 40, { medium: 'process', direction: 'out' }),
      port('air', 8, 100, { medium: 'air', direction: 'in' }),
      port('sludge', 64, 120, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'bar-screen',
    'treatment',
    [
      // 格栅渠：倾斜栅条 + 栅渣耙，进水在左、出水在右。
      path('channel', 'M 12 34 H 116 V 104 H 12 Z', 'none', 'outline', 3),
      path('water', 'M 16 60 H 112 V 100 H 16 Z', 'accentDim', 'none'),
      path('bars', 'M 44 34 L 58 104 M 56 34 L 70 104 M 68 34 L 82 104 M 80 34 L 94 104', 'none', 'outline'),
      path('rake', 'M 56 26 H 96 V 32 H 56 Z', 'accentDim', 'accent'),
      path('stubs', 'M 8 76 H 12 M 116 76 H 120')
    ],
    [
      port('in', 8, 76, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 76, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'dosing-tank',
    'treatment',
    [
      // 加药罐：罐体 + 顶部搅拌电机 + 底部桨叶，进口在顶部投加、出口在侧下部。
      path('body', 'M 36 32 C 36 20 92 20 92 32 V 100 C 92 112 36 112 36 100 Z', 'body'),
      path('liquid', 'M 40 62 Q 64 56 88 62 V 98 Q 64 108 40 98 Z', 'accentDim', 'none'),
      path('motor', 'M 54 8 H 74 V 26 H 54 Z', 'accentDim', 'accent'),
      path('shaft', 'M 64 26 V 92', 'none', 'accent'),
      path('blades', 'M 46 88 L 82 96 M 46 96 L 82 88', 'none', 'accent', 3),
      path('stubs', 'M 40 8 V 22 M 92 84 H 120')
    ],
    [
      port('in', 40, 8, { medium: 'chemical', direction: 'in' }),
      port('out', 120, 84, { medium: 'chemical', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  symbol(
    'sludge-dewatering',
    'treatment',
    [
      // 带式脱水机：上下滤带绕过压辊，泥饼从右侧排出，滤液从底部收集。
      path('frame', 'M 16 44 H 112 V 96 H 16 Z', 'body'),
      path('belt-top', 'M 16 62 H 112', 'none', 'muted'),
      path('belt-bottom', 'M 16 80 H 112', 'none', 'muted'),
      path('roller-a', 'M 44 71 A 9 9 0 1 1 26 71 A 9 9 0 1 1 44 71 Z', 'accentDim', 'accent'),
      path('roller-b', 'M 68 71 A 9 9 0 1 1 50 71 A 9 9 0 1 1 68 71 Z', 'accentDim', 'accent'),
      path('roller-c', 'M 92 71 A 9 9 0 1 1 74 71 A 9 9 0 1 1 92 71 Z', 'accentDim', 'accent'),
      path('cake', 'M 96 94 L 112 110 M 112 110 H 120', 'none', 'accent', 3),
      path('filtrate', 'M 64 96 V 120 M 56 114 H 72', 'none', 'accent'),
      path('stubs', 'M 8 50 H 16')
    ],
    [
      port('in', 8, 50, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 110, { medium: 'sludge', direction: 'out' }),
      port('filtrate', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'mixer',
    'treatment',
    [
      // 立式搅拌机：电机、安装法兰、搅拌轴与桨叶。装在池顶，没有工艺接管。
      path('motor', 'M 52 12 H 76 V 32 H 52 Z', 'accentDim', 'accent'),
      path('fins', 'M 58 16 V 28 M 64 16 V 28 M 70 16 V 28', 'none', 'body'),
      path('flange', 'M 44 32 H 84 V 38 H 44 Z', 'body'),
      path('shaft', 'M 64 38 V 94', 'none', 'outline', 3),
      path('propeller', 'M 38 94 Q 64 84 90 94 Q 64 104 38 94 Z', 'accent', 'accent'),
      path('guard', 'M 44 12 H 36 V 38 M 84 12 H 92 V 38', 'none', 'muted')
    ],
    [],
    ['running', 'alarm']
  ),
  symbol(
    'scraper',
    'treatment',
    [
      // 中心传动刮泥机：桥架与栏杆、中心驱动、竖轴、两支刮臂与刮板。
      path('bridge', 'M 12 42 H 116', 'none', 'outline', 3),
      path('rail', 'M 12 34 H 116', 'none', 'muted'),
      path('posts', 'M 24 34 V 42 M 64 34 V 42 M 104 34 V 42', 'none', 'muted'),
      path('drive', 'M 54 20 H 74 V 34 H 54 Z', 'accentDim', 'accent'),
      path('shaft', 'M 64 34 V 106', 'none', 'accent', 3),
      path('arms', 'M 64 106 L 32 92 M 64 106 L 96 92', 'none', 'accent', 3),
      path('blades', 'M 28 86 V 100 M 100 86 V 100', 'none', 'accent')
    ],
    [],
    ['running', 'alarm']
  ),
  symbol(
    'ph-meter',
    'instruments',
    [
      // 在线 pH 计：圆表头 + 内圈 pH 字样 + 下方插入式电极，与压力表的指针区分开。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'pH', 64, 68),
      path('probe', 'M 60 100 H 68 V 112 Q 64 120 60 112 Z', 'accentDim', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'conductivity-meter',
    'instruments',
    [
      // 电导率仪：表头内画方波，表示电导池的两极；电极板伸到管路上。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('wave', 'M 40 60 L 48 50 L 56 70 L 64 50 L 72 70 L 80 50 L 88 60', 'none', 'accent', 3),
      path('plates', 'M 56 100 H 72 M 56 108 H 72 M 64 100 V 120', 'none', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'turbidity-meter',
    'instruments',
    [
      // 浊度仪：表头内画散射光（入射光束 + 90° 散射光束），这是浊度测量的原理特征。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('beam', 'M 34 60 H 62', 'none', 'accent', 3),
      path('scatter', 'M 58 60 L 78 42 M 58 60 L 78 78 M 58 60 L 82 60', 'none', 'accent'),
      path('detector', 'M 84 52 H 92 V 68 H 84 Z', 'accentDim', 'accent'),
      path('probe', 'M 64 100 V 120', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'dissolved-oxygen-meter',
    'instruments',
    [
      // 溶解氧仪：表头内三个气泡 + 膜电极探头，曝气池最常用的在线仪表。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path(
        'bubbles',
        'M 52 66 A 6 6 0 1 1 40 66 A 6 6 0 1 1 52 66 Z M 70 54 A 5 5 0 1 1 60 54 A 5 5 0 1 1 70 54 Z M 78 70 A 4 4 0 1 1 70 70 A 4 4 0 1 1 78 70 Z',
        'none',
        'accent'
      ),
      path('membrane', 'M 56 100 H 72 V 110 Q 64 118 56 110 Z', 'accentDim', 'accent'),
      path('probe', 'M 64 118 V 120', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'residual-chlorine-meter',
    'instruments',
    [
      // 余氯仪：表头内一滴水（加药后余氯检测），下接取样管。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('drop', 'M 64 40 Q 78 58 64 72 Q 50 58 64 40 Z', 'accentDim', 'accent'),
      path('sample', 'M 44 104 H 84 M 64 104 V 120', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'level-switch',
    'instruments',
    [
      // 浮球液位开关：立杆 + 两个浮球 + 顶部接线盒，输出开关量而不是连续值。
      path('body', 'M 46 8 H 82 V 24 H 46 Z', 'accentDim', 'accent'),
      path('stem', 'M 64 24 V 116', 'none', 'outline', 3),
      path('float-high', 'M 82 44 A 10 14 0 1 1 62 44 A 10 14 0 1 1 82 44 Z', 'body', 'accent'),
      path('float-low', 'M 82 88 A 10 14 0 1 1 62 88 A 10 14 0 1 1 82 88 Z', 'body', 'accent'),
      path('marks', 'M 90 44 H 98 M 90 88 H 98', 'none', 'muted')
    ],
    [
      port('high', 64, 8, { direction: 'out' }),
      port('low', 64, 120, { direction: 'out' })
    ],
    ['alarm']
  ),
  symbol(
    'pressure-gauge',
    'instruments',
    [
      path('body', 'M 102 54 A 38 38 0 1 1 26 54 A 38 38 0 1 1 102 54 Z', 'body'),
      path('ticks', 'M 38 54 H 43 M 44 34 L 49 39 M 64 26 V 32 M 84 34 L 79 39 M 90 54 H 85'),
      path(
        'needle',
        'M 64 54 L 83 37 M 68 54 A 4 4 0 1 1 60 54 A 4 4 0 1 1 68 54 Z',
        'accent',
        'accent',
        3
      ),
      path('stem', 'M 58 92 V 108 H 70 V 92 M 64 108 V 120'),
      text('name', 'P', 64, 79)
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'flow-meter',
    'instruments',
    [
      ...flanges,
      path('body', circle, 'body'),
      text('name', 'F'),
      path('direction', 'M 46 84 H 82 M 74 78 L 82 84 L 74 90', 'none', 'accent'),
      path('transmitter', 'M 50 14 H 78 V 29 H 50 Z M 64 29 V 32', 'accentDim', 'accent')
    ],
    processFlow,
    ['value', 'alarm']
  ),
  symbol(
    'thermometer',
    'instruments',
    [
      path('body', 'M 54 20 A 10 10 0 0 1 74 20 V 79 A 21 21 0 1 1 54 79 Z', 'body'),
      path('mercury', 'M 60 43 H 68 V 87 A 12 12 0 1 1 60 87 Z', 'accent', 'accent'),
      path('scale', 'M 80 24 H 94 M 80 38 H 88 M 80 52 H 94 M 80 66 H 88'),
      path('tap', 'M 64 116 V 120')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'level-gauge',
    'instruments',
    [
      path('body', 'M 42 12 H 86 V 116 H 42 Z', 'body'),
      path('liquid', 'M 48 50 H 80 V 110 H 48 Z', 'accentDim', 'none'),
      path(
        'scale',
        'M 67 22 H 80 M 73 34 H 80 M 67 46 H 80 M 73 58 H 80 M 67 70 H 80 M 73 82 H 80 M 67 94 H 80'
      ),
      path('ports', 'M 24 24 H 42 M 24 104 H 42')
    ],
    [
      port('top', 24, 24, { direction: 'both' }),
      port('bottom', 24, 104, { direction: 'both' })
    ],
    ['value', 'alarm']
  ),
  symbol('sluice-gate', 'valves', [
    // 渠道闸门：门框 + 门板 + 启闭机螺杆，常见于进水渠与配水井。
    path('frame', 'M 28 20 H 100 V 112 H 28 Z', 'none', 'outline', 3),
    path('panel', 'M 36 40 H 92 V 104 H 36 Z', 'body'),
    path('ribs', 'M 36 56 H 92 M 36 72 H 92 M 36 88 H 92', 'none', 'muted'),
    path('stem', 'M 64 40 V 20 M 64 10 V 4', 'none', 'accent', 3),
    path('actuator', 'M 48 12 H 80 V 20 H 48 Z', 'accentDim', 'accent')
  ], processEither),
  symbol(
    'grit-chamber',
    'treatment',
    [
      // 沉砂池：平流渠道 + 底部集砂斗 + 砂水分离器接口。
      path('channel', 'M 12 32 H 116 V 84 H 12 Z', 'body'),
      path('rim', 'M 6 32 H 122', 'none', 'outline', 3),
      path('water', 'M 16 46 H 112 V 80 H 16 Z', 'accentDim', 'none'),
      path('hopper', 'M 40 84 H 88 L 76 108 H 52 Z', 'body'),
      path('grit', 'M 56 100 H 72', 'none', 'warm', 3),
      path('baffle', 'M 88 46 V 84', 'none', 'muted'),
      path('stubs', 'M 8 64 H 12 M 116 64 H 120 M 64 108 V 120')
    ],
    [...processFlow, port('grit', 64, 120, { medium: 'sludge', direction: 'out' })],
    ['level', 'alarm']
  ),
  symbol(
    'uv-disinfection',
    'treatment',
    [
      // 紫外消毒渠：渠道内两排紫外灯管，灯管两端接镇流器箱。
      path('channel', 'M 12 36 H 116 V 96 H 12 Z', 'body'),
      path('water', 'M 16 52 H 112 V 92 H 16 Z', 'accentDim', 'none'),
      path('lamps', 'M 28 60 V 84 M 44 60 V 84 M 60 60 V 84 M 76 60 V 84 M 92 60 V 84', 'none', 'accent', 3),
      path('ballast', 'M 24 20 H 100 V 32 H 24 Z', 'accentDim', 'accent'),
      path('wires', 'M 28 32 V 60 M 92 32 V 60', 'none', 'accent'),
      path('stubs', 'M 8 64 H 12 M 116 64 H 120')
    ],
    processFlow,
    ['running', 'alarm']
  ),
  symbol(
    'air-diffuser',
    'treatment',
    [
      // 曝气器按管段画：一根供气支管 + 三个盘式曝气头。
      path('header', 'M 8 40 H 120', 'none', 'outline', 4),
      path('drops', 'M 32 40 V 62 M 64 40 V 62 M 96 40 V 62', 'none', 'outline'),
      path(
        'disc-a',
        'M 46 76 A 14 6 0 1 1 18 76 A 14 6 0 1 1 46 76 Z',
        'accentDim',
        'accent'
      ),
      path(
        'disc-b',
        'M 78 76 A 14 6 0 1 1 50 76 A 14 6 0 1 1 78 76 Z',
        'accentDim',
        'accent'
      ),
      path(
        'disc-c',
        'M 110 76 A 14 6 0 1 1 82 76 A 14 6 0 1 1 110 76 Z',
        'accentDim',
        'accent'
      ),
      path('bubbles', 'M 24 56 V 52 M 34 50 V 46 M 56 56 V 52 M 66 50 V 46 M 88 56 V 52 M 98 50 V 46', 'none', 'accent')
    ],
    [port('in', 8, 40, { medium: 'air', direction: 'in' })],
    ['running', 'alarm']
  ),
  symbol(
    'screw-conveyor',
    'machines',
    [
      // 螺旋输送机：开口 U 型槽（顶边敞开）+ 螺旋叶片 + 端部驱动电机，进料在上、出料在槽底。
      path('trough', 'M 20 48 H 108 V 82 Q 108 88 100 88 H 28 Q 20 88 20 82 Z', 'body'),
      path('lip', 'M 16 48 H 112', 'none', 'accent', 3),
      path('spiral', 'M 28 62 Q 38 50 48 62 Q 58 74 68 62 Q 78 50 88 62 Q 96 72 102 64', 'none', 'accent', 3),
      path('motor', 'M 108 54 H 122 V 76 H 108 Z', 'accentDim', 'accent'),
      path('outlet', 'M 82 88 V 100 M 74 100 H 94', 'none', 'outline'),
      path('inlet', 'M 34 48 V 30 M 24 30 H 46', 'none', 'outline'),
      path('legs', 'M 30 88 V 100 M 98 88 V 100', 'none', 'muted')
    ],
    [
      port('in', 30, 28, { medium: 'sludge', direction: 'in' }),
      port('out', 80, 104, { medium: 'sludge', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'pipe-reducer',
    'pipes',
    [
      // 异径管：左大右小的锥形管段，两端法兰。
      path('body', 'M 24 44 H 62 L 104 56 V 72 L 62 84 H 24 Z', 'body'),
      path('flow', 'M 28 64 H 100 M 92 59 L 100 64 L 92 69', 'none', 'accent'),
      path('flanges', 'M 24 38 V 90 M 104 50 V 78', 'none', 'outline', 3)
    ],
    processFlow
  ),
  symbol(
    'pipe-flange',
    'pipes',
    [
      // 法兰连接：两段管端 + 一对法兰盘 + 螺栓。
      path('body', 'M 8 52 H 52 V 76 H 8 Z M 76 52 H 120 V 76 H 76 Z', 'body'),
      path('flange-a', 'M 52 40 V 88 M 60 40 V 88', 'none', 'outline', 3),
      path('flange-b', 'M 68 40 V 88 M 76 40 V 88', 'none', 'outline', 3),
      path('bolts', 'M 56 46 H 72 M 56 82 H 72', 'none', 'accent'),
      path('gasket', 'M 62 44 V 84', 'none', 'warm', 4)
    ],
    processFlow
  ),
  symbol(
    'sight-glass',
    'pipes',
    [
      // 视镜：管体不断开，中段加高成透明筒（玻璃框）+ 液位线，用于观察介质颜色与流动。
      path('body', 'M 8 56 H 120 V 74 H 8 Z', 'body'),
      path('glass', 'M 38 42 H 90 V 86 H 38 Z', 'body', 'accent', 3),
      path('level', 'M 44 72 H 84', 'none', 'accent'),
      path('flow', 'M 46 62 H 82 M 74 57 L 82 62 L 74 67', 'none', 'accent'),
      path('flanges', 'M 38 38 V 90 M 90 38 V 90', 'none', 'outline', 3)
    ],
    processFlow
  ),
  symbol(
    'static-mixer',
    'pipes',
    [
      // 管道混合器：管段内三片交叉折板，加药后靠折板完成混合。
      path('body', 'M 8 46 H 120 V 82 H 8 Z', 'body'),
      path('elements', 'M 34 46 L 50 82 M 50 46 L 34 82 M 62 46 L 78 82 M 78 46 L 62 82 M 90 46 L 106 82', 'none', 'accent', 3),
      path('flanges', 'M 14 40 V 88 M 114 40 V 88', 'none', 'outline', 3)
    ],
    processFlow
  ),
  symbol(
    'y-strainer',
    'pipes',
    [
      // Y 型过滤器：直管 + 斜向滤筒，滤筒端部带排污口。
      path('body', 'M 8 52 H 120 V 76 H 8 Z', 'body'),
      path('leg', 'M 52 76 L 68 112 H 84 L 84 76 Z', 'body'),
      path('screen', 'M 58 84 L 70 104 M 66 82 L 78 102', 'none', 'accent'),
      path('blowdown', 'M 76 112 V 120', 'none', 'outline'),
      path('flanges', 'M 14 46 V 82 M 114 46 V 82', 'none', 'outline', 3)
    ],
    [...processFlow, port('drain', 76, 120, { medium: 'process', direction: 'out' })]
  ),
  symbol(
    'pipe-straight',
    'pipes',
    [
      path('body', 'M 8 56 H 120 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 66 59 L 74 64 L 66 69', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78')
    ],
    processFlow,
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-elbow',
    'pipes',
    [
      path('body', 'M 56 8 H 72 V 48 Q 72 56 80 56 H 120 V 72 H 80 Q 56 72 56 48 Z', 'body'),
      path('flow', 'M 64 12 V 48 Q 64 64 80 64 H 116', 'none', 'accent'),
      path('flanges', 'M 50 14 H 78 M 114 50 V 78')
    ],
    [
      port('in', 64, 8, { medium: 'process', direction: 'in' }),
      port('out', 120, 64, { medium: 'process', direction: 'out' })
    ],
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-tee',
    'pipes',
    [
      path('body', 'M 8 56 H 56 V 8 H 72 V 56 H 120 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 64 64 V 12', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78 M 50 14 H 78')
    ],
    [...processEither, port('top', 64, 8, { medium: 'process', direction: 'both' })],
    ['flow', 'alarm']
  ),
  symbol(
    'pipe-cross',
    'pipes',
    [
      path('body', 'M 8 56 H 56 V 8 H 72 V 56 H 120 V 72 H 72 V 120 H 56 V 72 H 8 Z', 'body'),
      path('flow', 'M 12 64 H 116 M 64 12 V 116', 'none', 'accent'),
      path('flanges', 'M 14 50 V 78 M 114 50 V 78 M 50 14 H 78 M 50 114 H 78')
    ],
    fourWay,
    ['flow', 'alarm']
  ),
  symbol(
    'submersible-mixer',
    'machines',
    [
      // 潜水搅拌机：导杆 + 机身 + 螺旋桨，装在池壁上，只有机械安装，没有工艺接管。
      path('guide', 'M 28 8 V 120', 'none', 'muted', 3),
      path('clamps', 'M 28 40 H 44 M 28 88 H 44', 'none', 'outline'),
      path('body', 'M 52 44 H 92 Q 104 44 104 64 Q 104 84 92 84 H 52 Q 44 84 44 64 Q 44 44 52 44 Z', 'body'),
      path('motor', 'M 56 50 H 76 V 78 H 56 Z', 'accentDim', 'accent'),
      path('shaft', 'M 104 64 H 112', 'none', 'outline', 3),
      path('propeller', 'M 112 64 Q 120 50 124 64 Q 120 78 112 64 Z', 'accent', 'accent'),
      path('cable', 'M 30 8 Q 40 2 50 8', 'none', 'accent')
    ],
    [],
    ['running', 'alarm']
  ),
  symbol('pneumatic-ball-valve', 'valves', [
    // 气动球阀：球阀本体 + 顶部双作用气缸，两根气源管标出执行机构是气动的。
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('ball', 'M 76 64 A 12 12 0 1 1 52 64 A 12 12 0 1 1 76 64 Z', 'accentDim', 'accent'),
    path('bore', 'M 52 64 H 76', 'none', 'body', 4),
    path('stem', 'M 64 52 V 36'),
    path('actuator', 'M 42 22 H 86 V 36 H 42 Z', 'accentDim', 'accent'),
    path('piston', 'M 54 22 V 36', 'none', 'muted'),
    path('air', 'M 42 28 H 30 V 12 M 86 28 H 98 V 12', 'none', 'warm')
  ], processEither),
  symbol('electric-gate-valve', 'valves', [
    // 电动闸阀：闸阀本体 + 螺杆 + 顶部电机箱；与手动闸阀靠执行器而不是手轮区分。
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('gate', 'M 64 64 V 34 M 54 34 H 74', 'none', 'accent', 3),
    path('stem', 'M 64 34 V 28'),
    path('motor', 'M 46 10 H 82 V 28 H 46 Z', 'accentDim', 'accent'),
    text('name', 'M', 64, 25)
  ], processEither),
  symbol('pinch-valve', 'valves', [
    // 管夹阀（胶管阀）：阀体剖面与其它阀一致，中间那段是橡胶套管，两道夹板由顶部执行器压紧夹断流道。
    path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
    path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
    path('sleeve', 'M 50 50 H 78 V 78 H 50 Z', 'accentDim', 'accent'),
    path('clamps', 'M 44 58 H 84 M 44 70 H 84', 'none', 'accent', 3),
    path('stem', 'M 64 50 V 34'),
    path('actuator', 'M 46 18 H 82 V 34 H 46 Z', 'accentDim', 'accent')
  ], processEither),
  symbol('air-release-valve', 'valves', [
    // 排气阀：主管上接出的立管 + 浮球阀体 + 顶部排气口，排气口走 air 而不是工艺介质。
    path('main', 'M 8 88 H 120', 'none', 'outline', 4),
    path('riser', 'M 64 88 V 56', 'none', 'outline', 3),
    path('body', 'M 46 30 H 82 V 56 H 46 Z', 'body'),
    path('float', 'M 70 43 A 8 8 0 1 1 54 43 A 8 8 0 1 1 70 43 Z', 'accentDim', 'accent'),
    path('vent', 'M 64 30 V 14', 'none', 'outline'),
    path('cap', 'M 54 14 H 74', 'none', 'muted', 3)
  ], [...processEither, port('vent', 64, 8, { medium: 'air', direction: 'out' })]),
  symbol(
    'activated-carbon',
    'treatment',
    [
      // 活性炭吸附柱：立式筒体 + 上下封头 + 炭床层（斜线表示颗粒）+ 上下接管。
      path('body', 'M 36 20 H 92 V 108 H 36 Z', 'body'),
      path('caps', 'M 36 20 Q 64 10 92 20 M 36 108 Q 64 118 92 108', 'none', 'outline'),
      path('bed', 'M 40 56 H 88', 'none', 'accent', 3),
      path('media', 'M 44 62 L 52 90 M 56 62 L 64 90 M 68 62 L 76 90 M 80 62 L 88 90', 'none', 'accent'),
      path('support', 'M 40 92 H 88', 'none', 'muted'),
      path('nozzles', 'M 58 8 H 70 V 20 M 58 108 H 70 V 120', 'none', 'outline')
    ],
    [
      port('in', 64, 8, { medium: 'process', direction: 'in' }),
      port('out', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['pressure', 'level', 'alarm']
  ),
  symbol(
    'oil-separator',
    'treatment',
    [
      // 隔油池：浮油层 + 下部水层 + 导流隔板 + 顶部刮油板，油从右上方单独排出。
      path('shell', 'M 16 32 H 112 V 104 H 16 Z', 'body'),
      path('rim', 'M 10 32 H 118', 'none', 'outline', 3),
      path('oil', 'M 20 46 H 108 V 56 H 20 Z', 'warm', 'none'),
      path('water', 'M 20 56 H 108 V 100 H 20 Z', 'accentDim', 'none'),
      path('baffle', 'M 78 46 V 100', 'none', 'muted', 3),
      path('skimmer', 'M 28 40 H 80 V 46 H 28 Z', 'accentDim', 'accent'),
      path('stubs', 'M 8 78 H 16 M 108 46 H 120 M 108 78 H 120')
    ],
    [
      port('in', 8, 78, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 78, { medium: 'process', direction: 'out' }),
      port('oil', 120, 46, { medium: 'oil', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'equalization-basin',
    'treatment',
    [
      // 调节池：池体 + 水面波动线（表示来水不均匀）+ 顶置搅拌器，进水出水都在池壁。
      path('shell', 'M 20 36 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 36 H 114', 'none', 'outline', 3),
      path('water', 'M 24 60 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('wave', 'M 24 60 Q 34 54 44 60 T 64 60 T 84 60 T 104 60', 'none', 'accent'),
      path('motor', 'M 52 12 H 76 V 26 H 52 Z', 'accentDim', 'accent'),
      path('shaft', 'M 64 26 V 92', 'none', 'accent', 3),
      path('blades', 'M 46 88 L 82 94 M 46 94 L 82 88', 'none', 'accent'),
      path('stubs', 'M 8 76 H 20 M 108 76 H 120')
    ],
    processFlow,
    ['level', 'running', 'alarm']
  ),
  symbol(
    'digester',
    'treatment',
    [
      // 消化池：穹顶圆罐 + 内部搅拌 + 沼气出口，进出料都走污泥。
      path('dome', 'M 30 40 Q 64 4 98 40', 'body', 'outline'),
      path('body', 'M 30 40 V 104 Q 30 116 44 116 H 84 Q 98 116 98 104 V 40 Z', 'body'),
      path('liquid', 'M 34 70 H 94 V 104 Q 94 112 84 112 H 44 Q 34 112 34 104 Z', 'accentDim', 'none'),
      path('gas', 'M 64 16 V 8', 'none', 'outline', 3),
      path('gas-cap', 'M 54 8 H 74', 'none', 'muted'),
      path('motor', 'M 54 24 H 74 V 36 H 54 Z', 'accentDim', 'accent'),
      path('shaft', 'M 64 36 V 96', 'none', 'accent', 3),
      path('blades', 'M 46 92 L 82 98 M 46 98 L 82 92', 'none', 'accent'),
      path('stubs', 'M 8 84 H 30 M 98 84 H 116')
    ],
    [
      port('in', 8, 84, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 84, { medium: 'sludge', direction: 'out' }),
      port('gas', 64, 8, { medium: 'gas', direction: 'out' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'chlorine-contact-tank',
    'treatment',
    [
      // 接触消毒池：折流渠道（蛇形水流）+ 加氯点，保证接触时间。
      path('shell', 'M 16 32 H 112 V 104 H 16 Z', 'body'),
      path('rim', 'M 10 32 H 118', 'none', 'outline', 3),
      path('water', 'M 20 44 H 108 V 100 H 20 Z', 'accentDim', 'none'),
      path('baffle-a', 'M 56 44 V 78', 'none', 'outline', 3),
      path('baffle-b', 'M 88 66 V 100', 'none', 'outline', 3),
      path('flow', 'M 24 56 H 56 V 88 H 88 V 72 H 108', 'none', 'accent'),
      path('dosing', 'M 38 18 H 56 V 28 H 38 Z', 'accentDim', 'accent'),
      path('dose-line', 'M 47 28 V 44', 'none', 'accent'),
      path('stubs', 'M 8 56 H 16 M 108 72 H 120')
    ],
    [
      port('in', 8, 56, { medium: 'process', direction: 'in' }),
      port('out', 120, 72, { medium: 'process', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'orp-meter',
    'instruments',
    [
      // 在线 ORP 计：与 pH 计同款表头，靠表内 ORP 字样区分（氧化还原电位，单位 mV）。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'ORP', 64, 67),
      path('probe', 'M 60 100 H 68 V 112 Q 64 120 60 112 Z', 'accentDim', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'sludge-blanket-meter',
    'instruments',
    [
      // 污泥界面计：立杆 + 界面探头 + 泥水界面线，读的是「层高」而不是单点液位。
      path('body', 'M 46 8 H 82 V 24 H 46 Z', 'accentDim', 'accent'),
      path('stem', 'M 64 24 V 116', 'none', 'outline', 3),
      path('interface', 'M 24 80 H 104', 'none', 'warm', 3),
      path('probe', 'M 54 72 H 74 V 84 H 54 Z', 'body', 'accent'),
      path('marks', 'M 104 62 H 112 M 104 96 H 112', 'none', 'muted')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'ultrasonic-level',
    'instruments',
    [
      // 超声波液位计：顶部表头 + 喇叭口换能器 + 向下发射的声波锥 + 液面反射。
      path('body', 'M 44 8 H 84 V 28 H 44 Z', 'body'),
      path('horn', 'M 40 28 H 88 V 40 H 40 Z', 'accentDim', 'accent'),
      path('waves', 'M 50 50 Q 64 58 78 50 M 52 62 Q 64 70 76 62 M 56 74 Q 64 80 72 74', 'none', 'accent'),
      path('surface', 'M 32 96 H 96 V 112 H 32 Z', 'accentDim', 'none'),
      path('surface-line', 'M 26 96 H 102', 'none', 'accent', 3)
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'flexible-joint',
    'pipes',
    [
      // 可曲挠橡胶软接头：两端法兰之间是波纹橡胶筒，用来看减振段。
      path('body', 'M 8 52 H 36 V 76 H 8 Z M 92 52 H 120 V 76 H 92 Z', 'body'),
      path('bellows', 'M 36 52 H 44 V 76 H 52 V 52 H 60 V 76 H 68 V 52 H 76 V 76 H 84 V 52 H 92', 'none', 'outline', 3),
      path('flanges', 'M 36 44 V 84 M 92 44 V 84', 'none', 'outline', 3),
      path('flow', 'M 12 64 H 116 M 108 59 L 116 64 L 108 69', 'none', 'accent')
    ],
    processFlow,
    ['flow', 'alarm']
  ),
  symbol(
    'expansion-joint',
    'pipes',
    [
      // 套筒伸缩节：内管滑进外套筒，两端限位拉杆承受轴向推力。
      path('body', 'M 8 52 H 72 V 76 H 8 Z M 84 56 H 120 V 72 H 84 Z', 'body'),
      path('sleeve', 'M 56 46 H 92 V 82 H 56 Z', 'none', 'outline', 3),
      path('packing', 'M 56 54 H 64 M 56 74 H 64', 'none', 'warm', 3),
      path('rods', 'M 40 40 H 100 M 40 88 H 100', 'none', 'muted'),
      path('flow', 'M 12 64 H 116 M 108 59 L 116 64 L 108 69', 'none', 'accent')
    ],
    processFlow,
    ['flow', 'alarm']
  ),
  symbol(
    'rotary-drum-screen',
    'treatment',
    [
      // 转鼓格栅：渠道 + 半浸没的转鼓（鼓面栅条）+ 顶部冲洗水管 + 栅渣溜槽。
      // 与固定栅条的格栅渠靠「圆形鼓体 + 径向栅条 + 冲洗水」区分，不靠文字。
      path('channel', 'M 12 30 H 116 V 104 H 12 Z', 'none', 'outline', 3),
      path('water', 'M 16 58 H 112 V 100 H 16 Z', 'accentDim', 'none'),
      path('drum', 'M 82 68 A 26 26 0 1 1 30 68 A 26 26 0 1 1 82 68 Z', 'body', 'outline', 3),
      // 鼓面栅条用横向弦线表示：弦长随圆截面收窄，看起来就是包在鼓面上的筛网，
      // 而不是辐条（辐条会被读成叶轮，和风机撞形）。
      path(
        'bars',
        'M 36 52 H 76 M 32 60 H 80 M 30 68 H 82 M 32 76 H 80 M 36 84 H 76',
        'none',
        'accent'
      ),
      path('axis', 'M 56 68 A 4 4 0 1 1 48 68 A 4 4 0 1 1 56 68 Z', 'accentDim', 'accent'),
      // 旋转箭头：转鼓是转动设备，这条箭头是本图元区别于固定格栅的关键标记。
      path('rotate', 'M 64 32 A 22 22 0 0 1 82 44 M 82 44 L 74 43 M 82 44 L 80 36', 'none', 'accent'),
      path('spray', 'M 44 20 H 76 M 48 20 V 32 M 58 20 V 32 M 68 20 V 32', 'none', 'accent'),
      path('chute', 'M 86 44 L 110 30 M 86 52 L 110 38', 'none', 'muted', 3),
      path('stubs', 'M 8 76 H 12 M 116 76 H 120')
    ],
    [
      port('in', 8, 76, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 76, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'sand-filter',
    'treatment',
    [
      // 重力砂滤池：池体 + 上部水深 + 石英砂滤层（细点）+ 承托砾石层（粗点）+ 反冲洗配水。
      // 与折线表示滤料的普通过滤器区分：这里滤料是「颗粒点阵」，一眼能看出砂滤。
      path('shell', 'M 20 28 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 28 H 114', 'none', 'outline', 3),
      path('water', 'M 24 44 H 104 V 74 H 24 Z', 'accentDim', 'none'),
      path('surface', 'M 24 44 H 104', 'none', 'accent', 3),
      path('sand-bed', 'M 24 74 H 104', 'none', 'outline'),
      path(
        'sand',
        'M 32.5 79 A 2.5 2.5 0 1 1 27.5 79 A 2.5 2.5 0 1 1 32.5 79 Z M 44.5 79 A 2.5 2.5 0 1 1 39.5 79 A 2.5 2.5 0 1 1 44.5 79 Z M 56.5 79 A 2.5 2.5 0 1 1 51.5 79 A 2.5 2.5 0 1 1 56.5 79 Z M 68.5 79 A 2.5 2.5 0 1 1 63.5 79 A 2.5 2.5 0 1 1 68.5 79 Z M 80.5 79 A 2.5 2.5 0 1 1 75.5 79 A 2.5 2.5 0 1 1 80.5 79 Z M 92.5 79 A 2.5 2.5 0 1 1 87.5 79 A 2.5 2.5 0 1 1 92.5 79 Z M 38.5 84 A 2.5 2.5 0 1 1 33.5 84 A 2.5 2.5 0 1 1 38.5 84 Z M 50.5 84 A 2.5 2.5 0 1 1 45.5 84 A 2.5 2.5 0 1 1 50.5 84 Z M 62.5 84 A 2.5 2.5 0 1 1 57.5 84 A 2.5 2.5 0 1 1 62.5 84 Z M 74.5 84 A 2.5 2.5 0 1 1 69.5 84 A 2.5 2.5 0 1 1 74.5 84 Z M 86.5 84 A 2.5 2.5 0 1 1 81.5 84 A 2.5 2.5 0 1 1 86.5 84 Z M 98.5 84 A 2.5 2.5 0 1 1 93.5 84 A 2.5 2.5 0 1 1 98.5 84 Z',
        'none',
        'accent'
      ),
      path('gravel-bed', 'M 24 86 H 104', 'none', 'outline'),
      path(
        'gravel',
        'M 34.5 90 A 3.5 3.5 0 1 1 27.5 90 A 3.5 3.5 0 1 1 34.5 90 Z M 45.5 90 A 3.5 3.5 0 1 1 38.5 90 A 3.5 3.5 0 1 1 45.5 90 Z M 56.5 90 A 3.5 3.5 0 1 1 49.5 90 A 3.5 3.5 0 1 1 56.5 90 Z M 67.5 90 A 3.5 3.5 0 1 1 60.5 90 A 3.5 3.5 0 1 1 67.5 90 Z M 78.5 90 A 3.5 3.5 0 1 1 71.5 90 A 3.5 3.5 0 1 1 78.5 90 Z M 89.5 90 A 3.5 3.5 0 1 1 82.5 90 A 3.5 3.5 0 1 1 89.5 90 Z M 100.5 90 A 3.5 3.5 0 1 1 93.5 90 A 3.5 3.5 0 1 1 100.5 90 Z',
        'none',
        'muted'
      ),
      path('underdrain', 'M 30 98 H 98 M 38 98 V 104 M 64 98 V 104 M 90 98 V 104', 'none', 'accent'),
      path('inlet', 'M 8 48 H 24', 'none', 'outline'),
      path('trough', 'M 96 34 H 106 V 44 H 96 Z', 'body', 'muted'),
      path('backwash', 'M 120 96 H 104', 'none', 'outline'),
      path('outlet', 'M 64 104 V 120', 'none', 'outline')
    ],
    [
      port('in', 8, 48, { medium: 'process', direction: 'in' }),
      port('out', 64, 120, { medium: 'process', direction: 'out' }),
      port('backwash', 120, 96, { medium: 'process', direction: 'in' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'grit-separator',
    'treatment',
    [
      // 砂水分离器：集水箱（进砂水、溢流清水）+ 斜置螺旋提升槽 + 顶端驱动与排砂口。
      // 槽的下端沉在集水箱的砂斗里、上端伸出池外，设备是一体的，不能画成悬空斜杆。
      // 与螺旋输送机靠「斜置 + 集水箱 + 溢流」区分，与沉砂池靠「不带池体、只做砂水分离」区分。
      path('tank', 'M 14 60 H 58 V 110 H 14 Z', 'body'),
      path('tank-rim', 'M 8 60 H 64', 'none', 'outline', 3),
      path('tank-water', 'M 18 74 H 54 V 106 H 18 Z', 'accentDim', 'none'),
      path('surface', 'M 18 74 H 54', 'none', 'accent'),
      path('inlet', 'M 8 90 H 14', 'none', 'outline', 3),
      path('overflow', 'M 58 96 H 72', 'none', 'outline', 3),
      // 槽体：11 宽 / 沿轴 80 长的斜筒，下端在砂斗内、上端接驱动箱。
      path('screw-case', 'M 40.7 100.5 L 92.7 36.5 L 101.3 43.5 L 49.3 107.5 Z', 'body', 'outline'),
      path('lip', 'M 40.7 100.5 L 92.7 36.5', 'none', 'accent', 3),
      // 螺旋带：一条在槽宽内来回摆动的折线 —— 这才是螺旋叶片在侧视图里的样子；
      // 画成等距横挡会被读成「梯子」。
      path(
        'helix',
        'M 44.7 98.4 L 54.8 98 L 53.2 87.9 L 63.3 87.5 L 61.7 77.5 L 71.8 77 L 70.2 67 L 80.3 66.5 L 78.7 56.5 L 88.8 56.1 L 87.2 46 L 97.3 45.6',
        'none',
        'accent',
        2.5
      ),
      path('drive', 'M 86 12 H 110 V 30 H 86 Z', 'accentDim', 'accent'),
      path('coupling', 'M 98 30 V 38', 'none', 'accent', 3),
      path('sand-out', 'M 101 40 H 120', 'none', 'outline', 3),
      path('sand-cap', 'M 101 34 V 46', 'none', 'muted')
    ],
    [
      port('in', 8, 90, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 40, { medium: 'sludge', direction: 'out' }),
      port('water', 72, 96, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'distribution-well',
    'treatment',
    [
      // 配水井：中心进水导流筒 + 池内三道溢流堰把水均匀分成三格 + 每格一条出水管。
      // 「一进三出」是这个图元唯一的识别特征：井体 + 中心筒 + 三条出口管同时出现。
      path('shell', 'M 20 32 H 108 V 100 H 20 Z', 'body'),
      path('rim', 'M 14 32 H 114', 'none', 'outline', 3),
      path('water', 'M 24 50 H 104 V 96 H 24 Z', 'accentDim', 'none'),
      path('surface', 'M 24 50 H 104', 'none', 'accent'),
      // 中心导流筒：进水从顶部接入，筒体落到水面以下。
      path('inlet', 'M 64 8 V 18', 'none', 'outline', 3),
      path('inlet-cap', 'M 54 8 H 74', 'none', 'muted', 3),
      path('barrel', 'M 58 18 H 70 V 62 H 58 Z', 'body', 'accent'),
      path('barrel-mouth', 'M 58 62 H 70', 'none', 'accent', 3),
      // 三道溢流堰：从水面起、落到池底，把池子分成等宽三格。
      path('weir-a', 'M 48 50 V 96 M 84 50 V 96', 'none', 'outline', 3),
      // 三条出水管：每格底部一条，等间距，直观表达分流。
      path('outlets', 'M 34 100 V 120 M 66 100 V 120 M 96 100 V 120', 'none', 'outline', 3)
    ],
    [
      port('in', 64, 8, { medium: 'process', direction: 'in' }),
      port('out-a', 34, 120, { medium: 'process', direction: 'out' }),
      port('out-b', 66, 120, { medium: 'process', direction: 'out' }),
      port('out-c', 96, 120, { medium: 'process', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'lift-station',
    'treatment',
    [
      // 提升泵站：集水井 + 两台潜污泵 + 各自的出水立管汇到一根压力总管，进水管从井壁接入。
      // 与单台潜污泵靠「井体 + 双泵 + 顶部总管」区分。
      path('shell', 'M 16 32 H 112 V 108 H 16 Z', 'body'),
      path('rim', 'M 10 32 H 118', 'none', 'outline', 3),
      path('water', 'M 20 58 H 108 V 104 H 20 Z', 'accentDim', 'none'),
      path('surface', 'M 20 58 H 108', 'none', 'accent'),
      path(
        'pump-a',
        'M 36 74 H 56 V 90 Q 56 98 46 98 Q 36 98 36 90 Z',
        'body',
        'outline'
      ),
      path(
        'pump-b',
        'M 72 74 H 92 V 90 Q 92 98 82 98 Q 72 98 72 90 Z',
        'body',
        'outline'
      ),
      path('impeller-a', 'M 50 82 A 4 4 0 1 1 42 82 A 4 4 0 1 1 50 82 Z', 'accentDim', 'accent'),
      path('impeller-b', 'M 86 82 A 4 4 0 1 1 78 82 A 4 4 0 1 1 86 82 Z', 'accentDim', 'accent'),
      path('strainer', 'M 38 98 V 104 M 46 98 V 104 M 54 98 V 104 M 74 98 V 104 M 82 98 V 104 M 90 98 V 104', 'none', 'accent'),
      path('riser-a', 'M 46 74 V 22', 'none', 'outline', 3),
      path('riser-b', 'M 82 74 V 22', 'none', 'outline', 3),
      path('header', 'M 46 22 H 82', 'none', 'outline', 3),
      path('main', 'M 64 22 V 8', 'none', 'outline', 3),
      path('inlet', 'M 8 78 H 16', 'none', 'outline'),
      path('level', 'M 100 64 H 106 M 100 74 H 106 M 100 84 H 106', 'none', 'muted')
    ],
    [
      port('in', 8, 78, { medium: 'sewage', direction: 'in' }),
      port('out', 64, 8, { medium: 'process', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  symbol(
    'anaerobic-tank',
    'treatment',
    [
      // 厌氧池：加盖密封（抑制复氧）+ 侧装潜水搅拌机，不曝气、不带气泡。
      // 与调节池（顶置搅拌 + 水面波动）和好氧池（曝气支管 + 气泡）靠「盖板 + 侧装搅拌」区分。
      path('shell', 'M 20 40 H 108 V 104 H 20 Z', 'body'),
      path('cover', 'M 14 34 H 114 V 40 H 14 Z', 'body', 'outline', 3),
      path('cover-ribs', 'M 30 34 V 40 M 52 34 V 40 M 76 34 V 40 M 98 34 V 40', 'none', 'muted'),
      path('water', 'M 24 60 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('mixer-body', 'M 32 82 H 54 Q 62 82 62 90 Q 62 98 54 98 H 32 Z', 'body', 'accent'),
      path('mixer-prop', 'M 62 90 Q 72 82 76 90 Q 72 98 62 90 Z', 'accent', 'accent'),
      path('mixer-prop-hub', 'M 68 90 A 3 3 0 1 1 62 90 A 3 3 0 1 1 68 90 Z', 'body'),
      // 导杆从机身顶上垂直挂到盖板下沿：池内件，不画出池壁。
      path('mixer-guide', 'M 36 82 V 40', 'none', 'muted', 3),
      path('mixer-clamp', 'M 30 46 H 42 M 30 56 H 42', 'none', 'muted'),
      path('stubs', 'M 8 72 H 20 M 108 72 H 120')
    ],
    processFlow,
    ['level', 'running', 'alarm']
  ),
  symbol(
    'anoxic-tank',
    'treatment',
    [
      // 缺氧池：池底卧式推进器 + 池内硝化液回流箭头（右→左），不设曝气。
      // 与厌氧池靠「敞口 + 回流箭头 + 推进器」区分：这条暖色回流箭头是本图元独有的内部特征。
      path('shell', 'M 20 40 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 40 H 114', 'none', 'outline', 3),
      path('water', 'M 24 56 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('propulsor-body', 'M 26 84 H 48 Q 54 84 54 92 Q 54 100 48 100 H 26 Z', 'body', 'accent'),
      path('propulsor-shaft', 'M 54 92 H 60', 'none', 'accent', 3),
      // 三叶桨按叶片画（不是十字）：潜水推进器是大流量低扬程设备，桨叶形态是它的识别特征。
      path(
        'propulsor-blades',
        'M 60 92 L 70 84 M 60 92 L 72 92 M 60 92 L 70 100',
        'none',
        'accent',
        3
      ),
      path('propulsor-hub', 'M 63 92 A 3 3 0 1 1 57 92 A 3 3 0 1 1 63 92 Z', 'accent'),
      path('recycle', 'M 96 66 H 40', 'none', 'warm', 3),
      path('recycle-head', 'M 48 60 L 40 66 L 48 72', 'none', 'warm', 3),
      path('stubs', 'M 8 72 H 20 M 108 72 H 120')
    ],
    processFlow,
    ['level', 'running', 'alarm']
  ),
  symbol(
    'sbr-tank',
    'treatment',
    [
      // SBR 序批池：池内曝气盘（反应段）+ 浮动滗水器（排水段）+ 底部排泥，分序批运行。
      // 与好氧池靠「水面上的滗水堰 + 出水管」区分，与二沉池靠「没有刮泥桥」区分。
      path('shell', 'M 20 36 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 36 H 114', 'none', 'outline', 3),
      path('water', 'M 24 58 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('surface', 'M 24 58 H 104', 'none', 'accent'),
      path('decanter', 'M 60 58 H 94 V 68 H 60 Z', 'accentDim', 'accent'),
      path('decanter-weir', 'M 60 58 H 94', 'none', 'body'),
      path('decanter-arm', 'M 94 63 H 108', 'none', 'outline', 3),
      path('air-header', 'M 32 96 H 84', 'none', 'accent', 3),
      path('drops', 'M 40 90 V 96 M 56 90 V 96 M 72 90 V 96', 'none', 'accent'),
      path(
        'bubbles',
        'M 43 84 A 2.5 2.5 0 1 1 38 84 A 2.5 2.5 0 1 1 43 84 Z M 59 80 A 2.5 2.5 0 1 1 54 80 A 2.5 2.5 0 1 1 59 80 Z M 75 84 A 2.5 2.5 0 1 1 70 84 A 2.5 2.5 0 1 1 75 84 Z',
        'none',
        'body'
      ),
      path('air-in', 'M 8 96 H 32', 'none', 'outline'),
      path('stubs', 'M 8 72 H 20 M 108 63 H 120 M 64 104 V 120')
    ],
    [
      port('in', 8, 72, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 63, { medium: 'process', direction: 'out' }),
      port('air', 8, 96, { medium: 'air', direction: 'in' }),
      port('sludge', 64, 120, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  symbol(
    'ozone-contact-tank',
    'treatment',
    [
      // 臭氧接触池：池底三只布气盘 + 上升气泡（臭氧微气泡），进气管从池壁下部进入。
      // 与好氧池的「干管 + 支管 + 点状气泡」区分：这里是「三只盘式布气头 + 大片气泡区」。
      path('shell', 'M 20 36 H 108 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 36 H 114', 'none', 'outline', 3),
      path('water', 'M 24 52 H 104 V 100 H 24 Z', 'accentDim', 'none'),
      path('surface', 'M 24 52 H 104', 'none', 'accent'),
      path(
        'disc-a',
        'M 46 94 A 11 4 0 1 1 24 94 A 11 4 0 1 1 46 94 Z',
        'accentDim',
        'accent'
      ),
      path(
        'disc-b',
        'M 72 94 A 11 4 0 1 1 50 94 A 11 4 0 1 1 72 94 Z',
        'accentDim',
        'accent'
      ),
      path(
        'disc-c',
        'M 98 94 A 11 4 0 1 1 76 94 A 11 4 0 1 1 98 94 Z',
        'accentDim',
        'accent'
      ),
      path(
        'bubbles',
        'M 37 84 A 3 3 0 1 1 31 84 A 3 3 0 1 1 37 84 Z M 46.5 74 A 2.5 2.5 0 1 1 41.5 74 A 2.5 2.5 0 1 1 46.5 74 Z M 59 84 A 3 3 0 1 1 53 84 A 3 3 0 1 1 59 84 Z M 68.5 74 A 2.5 2.5 0 1 1 63.5 74 A 2.5 2.5 0 1 1 68.5 74 Z M 79 84 A 3 3 0 1 1 73 84 A 3 3 0 1 1 79 84 Z M 88.5 74 A 2.5 2.5 0 1 1 83.5 74 A 2.5 2.5 0 1 1 88.5 74 Z M 99 84 A 3 3 0 1 1 93 84 A 3 3 0 1 1 99 84 Z',
        'none',
        'accent'
      ),
      path('gas-in', 'M 8 100 H 30', 'none', 'outline'),
      path('stubs', 'M 8 64 H 20 M 108 64 H 120')
    ],
    [
      port('in', 8, 64, { medium: 'process', direction: 'in' }),
      port('out', 120, 64, { medium: 'process', direction: 'out' }),
      port('ozone', 8, 100, { medium: 'gas', direction: 'in' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'sludge-thickener',
    'treatment',
    [
      // 污泥浓缩池：圆池立面 + 锥底 + 中心进泥导流筒 + 周边溢流堰，上清液与浓缩污泥分别排出。
      // 与圆形池（顶部走道 + 刮臂）和沉淀池（俯视）区分：本图元是「锥底 + 中心导流筒」。
      path('wall', 'M 24 32 V 86 Q 24 96 34 96 H 94 Q 104 96 104 86 V 32 Z', 'body'),
      path('rim', 'M 18 32 H 110', 'none', 'outline', 3),
      path('cone', 'M 34 96 L 54 118 H 74 L 94 96', 'body'),
      path('cone-line', 'M 34 96 L 54 118 H 74 L 94 96', 'none', 'outline', 2),
      path('water', 'M 28 58 H 100 V 92 H 28 Z', 'accentDim', 'none'),
      path('surface', 'M 28 58 H 100', 'none', 'accent'),
      path('feed', 'M 64 8 V 50', 'none', 'outline', 3),
      path('feed-cap', 'M 54 8 H 74', 'none', 'muted', 3),
      path('bell', 'M 52 50 H 76 V 60 H 52 Z', 'body', 'accent'),
      path('launder', 'M 24 46 H 40 V 58 H 24 Z', 'body', 'muted'),
      path('overflow', 'M 24 52 H 8', 'none', 'outline'),
      path('scraper', 'M 40 90 L 88 90', 'none', 'accent', 3),
      path('shaft', 'M 64 60 V 90', 'none', 'accent'),
      path('sludge', 'M 64 118 V 120', 'none', 'outline')
    ],
    [
      port('in', 64, 8, { medium: 'sludge', direction: 'in' }),
      port('out', 8, 52, { medium: 'process', direction: 'out' }),
      port('sludge', 64, 120, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  symbol(
    'cod-meter',
    'instruments',
    [
      // 在线 COD 仪：同款圆表头 + COD 字样 + 下方消解比色池（两侧光窗 + 光束），区别于 pH/ORP 的电极探头。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'COD', 64, 67),
      path('cell', 'M 52 96 H 76 V 114 H 52 Z', 'body', 'accent'),
      path('beam', 'M 40 105 H 52 M 76 105 H 88', 'none', 'accent', 3),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'ammonia-meter',
    'instruments',
    [
      // 在线氨氮仪：同款圆表头 + NH3-N 字样 + 下方蒸馏/取样瓶与滴液，区别于 COD 的比色池。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'NH3-N', 64, 67),
      path('flask', 'M 54 96 H 74 V 108 Q 74 116 64 116 Q 54 116 54 108 Z', 'body', 'accent'),
      path('drop', 'M 64 86 Q 70 94 64 100 Q 58 94 64 86 Z', 'accentDim', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'mlss-meter',
    'instruments',
    [
      // 在线污泥浓度计（MLSS）：圆表头 + MLSS 字样 + 浸没式大面积探头（双圆盘 + 测量光路），
      // 探头形态与 pH/DO 的细杆电极不同，一眼能分出「插入池内的光学探头」。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'MLSS', 64, 67),
      path('stem', 'M 64 100 V 106', 'none', 'outline', 3),
      path('head-plate', 'M 44 106 H 84 V 114 H 44 Z', 'accentDim', 'accent'),
      path('optics', 'M 52 114 H 76', 'none', 'accent', 3),
      path('path', 'M 52 110 H 76', 'none', 'body', 2),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'pipe-blind-flange',
    'pipes',
    [
      // 盲板：两侧管段 + 一对法兰 + 中间插死的盲板盘（带手柄），表示隔离点。
      // 与法兰连接靠「法兰之间是实心盘而不是垫片」区分：这里中间那圈是 accent 实心板。
      path('pipe', 'M 8 52 H 50 V 76 H 8 Z M 78 52 H 120 V 76 H 78 Z', 'body'),
      path('flange-a', 'M 50 42 V 86', 'none', 'outline', 3),
      path('flange-b', 'M 78 42 V 86', 'none', 'outline', 3),
      path('blank', 'M 56 46 H 72 V 82 H 56 Z', 'accentDim', 'accent'),
      path('handle', 'M 64 46 V 32 M 56 32 H 72', 'none', 'accent', 3),
      path('bolts', 'M 50 48 H 78 M 50 80 H 78', 'none', 'muted')
    ],
    processEither
  ),
  symbol(
    'pipe-trap',
    'pipes',
    [
      // 存水弯：U 形水封，两端竖直向上；水封深度用两道暖色水位线标出。
      // 三条同路径不同线宽的描边做出「管壁 + 管腔」同心效果，管道类图元里只有它用竖向 U 形。
      path(
        'pipe-outer',
        'M 34 10 V 76 Q 34 98 56 98 H 72 Q 94 98 94 76 V 10',
        'none',
        'outline',
        18
      ),
      path(
        'pipe-inner',
        'M 34 10 V 76 Q 34 98 56 98 H 72 Q 94 98 94 76 V 10',
        'none',
        'body',
        10
      ),
      path(
        'seal',
        'M 34 72 V 76 Q 34 98 56 98 H 72 Q 94 98 94 76 V 72',
        'none',
        'accent',
        3
      ),
      path('flanges', 'M 22 14 H 46 M 82 14 H 106', 'none', 'muted', 3)
    ],
    [
      port('in', 34, 8, { medium: 'process', direction: 'in' }),
      port('out', 94, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  symbol(
    'oxidation-ditch',
    'treatment',
    [
      // 氧化沟按俯视画跑道形环沟：外环是池壁、内圈是水面、中心是隔墙（岛），水流沿沟循环。
      // 与沉淀池（正圆 + 刮臂）、矩形池（立面 + 导流板）靠「跑道形 + 两台表曝机」区分。
      path('shell', 'M 36 48 H 90 A 22 22 0 0 1 90 92 H 36 A 22 22 0 0 1 36 48 Z', 'body'),
      path('water', 'M 42 54 H 84 A 16 16 0 0 1 84 86 H 42 A 16 16 0 0 1 42 54 Z', 'accentDim', 'none'),
      path('island', 'M 54 60 H 72 A 10 10 0 0 1 72 80 H 54 A 10 10 0 0 1 54 60 Z', 'body', 'outline'),
      // 表曝机按「圆盘 + 十字刷」画，压在两条直沟的水面上，不画成池外设备。
      path('aerator-a', 'M 53 57 A 5 5 0 1 1 63 57 A 5 5 0 1 1 53 57 Z M 58 52 V 62 M 53 57 H 63', 'accentDim', 'accent'),
      path('aerator-b', 'M 74 83 A 5 5 0 1 1 84 83 A 5 5 0 1 1 74 83 Z M 79 78 V 88 M 74 83 H 84', 'accentDim', 'accent'),
      // 上下两条直沟各一个方向箭头：读出来是环流，不是一进一出直穿。
      path('flow-a', 'M 66 57 H 74 M 70 54 L 74 57 L 70 60', 'none', 'accent'),
      path('flow-b', 'M 72 83 H 64 M 68 80 L 64 83 L 68 86', 'none', 'accent'),
      path('stubs', 'M 8 70 H 20 M 106 70 H 120', 'none', 'outline')
    ],
    processFlow,
    ['level', 'running', 'alarm']
  ),
  symbol(
    'air-flotation',
    'treatment',
    [
      // 气浮池：水面浮渣层 + 池内溶气释放器 + 上升微气泡，浮渣与清水分别排出。
      // 与隔油池（竖直导流隔板 + 顶部刮油板）靠「池内释放器 + 成片气泡」区分。
      path('shell', 'M 16 36 H 96 V 104 H 16 Z', 'body'),
      path('rim', 'M 10 36 H 102', 'none', 'outline', 3),
      path('water', 'M 20 56 H 92 V 100 H 20 Z', 'accentDim', 'none'),
      path('scum', 'M 20 46 H 92 V 56 H 20 Z', 'warm', 'none'),
      path('skimmer', 'M 84 40 L 96 46 H 84 Z', 'accentDim', 'accent'),
      // 溶气释放器浸在池内左侧，气从它上方成片上升（空心圆：深水里实心圆会糊成黑点）。
      path('releaser', 'M 26 66 H 46 V 84 H 26 Z', 'body', 'accent'),
      path('releaser-lines', 'M 30 72 H 42 M 30 78 H 42', 'none', 'muted'),
      path(
        'bubbles',
        'M 40 60 A 3 3 0 1 1 34 60 A 3 3 0 1 1 40 60 Z M 50 64 A 2.5 2.5 0 1 1 45 64 A 2.5 2.5 0 1 1 50 64 Z M 60 72 A 3 3 0 1 1 54 72 A 3 3 0 1 1 60 72 Z M 68 64 A 2.5 2.5 0 1 1 63 64 A 2.5 2.5 0 1 1 68 64 Z M 74 78 A 3 3 0 1 1 68 78 A 3 3 0 1 1 74 78 Z M 80 70 A 2.5 2.5 0 1 1 75 70 A 2.5 2.5 0 1 1 80 70 Z',
        'none',
        'accent'
      ),
      path('stubs', 'M 8 88 H 26 M 92 84 H 120 M 92 50 H 120', 'none', 'outline')
    ],
    [
      port('in', 8, 88, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 84, { medium: 'process', direction: 'out' }),
      port('scum', 120, 50, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  symbol(
    'neutralization-tank',
    'treatment',
    [
      // 中和池：池体 + 两条加药管（酸 / 碱自顶部投加）+ 浸入水中的 pH 电极。
      // 与调节池（水面波动 + 顶置搅拌器）靠「两根加药立管 + 电极」区分。
      path('shell', 'M 20 40 H 104 V 104 H 20 Z', 'body'),
      path('rim', 'M 14 40 H 110', 'none', 'outline', 3),
      path('water', 'M 24 58 H 100 V 100 H 24 Z', 'accentDim', 'none'),
      path('feed-acid', 'M 40 10 V 58', 'none', 'outline'),
      path('feed-acid-cap', 'M 33 10 H 47', 'none', 'muted'),
      path('valve-acid', 'M 34 32 H 46 V 40 H 34 Z', 'accentDim', 'accent'),
      path('drip-acid', 'M 40 60 L 36 66 H 44 Z', 'warm', 'warm'),
      path('feed-alkali', 'M 84 10 V 58', 'none', 'outline'),
      path('feed-alkali-cap', 'M 77 10 H 91', 'none', 'muted'),
      path('valve-alkali', 'M 78 32 H 90 V 40 H 78 Z', 'accentDim', 'accent'),
      path('drip-alkali', 'M 84 60 L 80 66 H 88 Z', 'warm', 'warm'),
      path('probe', 'M 62 24 V 74', 'none', 'accent'),
      path('probe-tip', 'M 58 74 H 66 V 82 H 58 Z', 'accentDim', 'accent'),
      path('stubs', 'M 8 76 H 20 M 104 76 H 120', 'none', 'outline')
    ],
    [
      port('in', 8, 76, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 76, { medium: 'process', direction: 'out' }),
      port('acid', 40, 8, { medium: 'chemical', direction: 'in' }),
      port('alkali', 84, 8, { medium: 'chemical', direction: 'in' })
    ],
    ['value', 'level', 'alarm']
  ),
  symbol(
    'deodorization-tower',
    'treatment',
    [
      // 除臭塔：立式塔体 + 三层填料（横向层带）+ 顶部离心风机箱，臭气下进上出。
      // 与活性炭吸附柱（圆筒 + 斜线颗粒 + 上下封头）靠「方形塔体 + 横向层带 + 风机箱」区分。
      path('body', 'M 36 22 H 92 V 104 H 36 Z', 'body'),
      path('packing-a', 'M 40 48 H 88', 'none', 'accent', 3),
      path('packing-b', 'M 40 60 H 88', 'none', 'accent', 3),
      path('packing-c', 'M 40 72 H 88', 'none', 'accent', 3),
      path('packing-ticks', 'M 46 44 L 54 52 M 62 44 L 70 52 M 78 44 L 86 52', 'none', 'muted'),
      path('fan-box', 'M 44 10 H 84 V 22 H 44 Z', 'accentDim', 'accent'),
      path('fan', 'M 64 11 V 21 M 54 16 H 74', 'none', 'accent'),
      path('inlet', 'M 8 92 H 36', 'none', 'outline', 3),
      path('legs', 'M 40 104 V 116 M 88 104 V 116 M 32 116 H 96', 'none', 'muted')
    ],
    [
      port('in', 8, 92, { medium: 'gas', direction: 'in' }),
      port('out', 64, 8, { medium: 'gas', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'plate-frame-press',
    'treatment',
    [
      // 板框压滤机：上下主梁 + 固定头板与尾板 + 中间一叠滤板 + 右侧液压缸。
      // 与带式脱水机（上下滤带 + 三个压辊）靠「竖立滤板组 + 液压缸」区分。
      path('beam-top', 'M 14 36 H 114', 'none', 'outline', 3),
      path('beam-bottom', 'M 14 92 H 114', 'none', 'outline', 3),
      path('head', 'M 24 30 V 98', 'none', 'outline', 3),
      path('tail', 'M 96 30 V 98', 'none', 'outline', 3),
      path('plates', 'M 32 40 H 90 V 88 H 32 Z', 'accentDim', 'accent'),
      path('plate-gaps', 'M 45 40 V 88 M 56 40 V 88 M 67 40 V 88 M 78 40 V 88', 'none', 'outline'),
      path('cylinder', 'M 100 48 H 116 V 80 H 100 Z', 'accentDim', 'accent'),
      path('piston', 'M 96 64 H 100', 'none', 'accent', 3),
      path('filtrate', 'M 50 92 V 104 M 42 104 H 58', 'none', 'outline'),
      path('legs', 'M 26 98 V 112 M 106 98 V 112', 'none', 'muted')
    ],
    [
      port('in', 24, 20, { medium: 'sludge', direction: 'in' }),
      port('out', 50, 108, { medium: 'process', direction: 'out' }),
      port('cake', 96, 20, { medium: 'sludge', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'peristaltic-pump',
    'machines',
    [
      // 蠕动泵（软管泵）：圆形泵头 + 转子 + 三个压辊 + 被压扁的软管，管两端接进出水管。
      // 与离心泵（蜗壳 + 叶轮）和隔膜计量泵（机身 + 计量头）靠「圆泵头 + 压辊」区分。
      path('housing', 'M 94 60 A 30 30 0 1 1 34 60 A 30 30 0 1 1 94 60 Z', 'body'),
      path('rotor', 'M 80 60 A 16 16 0 1 1 48 60 A 16 16 0 1 1 80 60 Z', 'none', 'accent'),
      path(
        'rollers',
        'M 68.5 49 A 4.5 4.5 0 1 1 59.5 49 A 4.5 4.5 0 1 1 68.5 49 Z M 59 65.5 A 4.5 4.5 0 1 1 50 65.5 A 4.5 4.5 0 1 1 59 65.5 Z M 78 65.5 A 4.5 4.5 0 1 1 69 65.5 A 4.5 4.5 0 1 1 78 65.5 Z',
        'accentDim',
        'accent'
      ),
      // 软管绕泵头下半圈（半径 34 > 泵头 30），两端各接一段直管；压在泵头外缘读作「挤压软管」。
      path('hose', 'M 30 68 A 34 34 0 0 0 98 68', 'none', 'warm', 5),
      path('inlet', 'M 8 68 H 30', 'none', 'outline', 3),
      path('outlet', 'M 98 68 H 120', 'none', 'outline', 3),
      path('flanges', 'M 12 62 V 74 M 116 62 V 74', 'none', 'muted')
    ],
    processFlow,
    ['running', 'alarm']
  ),
  symbol(
    'bucket-elevator',
    'machines',
    [
      // 斗式提升机：倾斜机壳 + 沿程料斗 + 顶部头轮与驱动电机 + 底部进料槽。
      // 与螺旋输送机（水平 U 型槽 + 螺旋叶片）靠「倾斜机壳 + 逐个料斗」区分。
      path('casing', 'M 24 104 L 84 22 H 102 L 42 104 Z', 'body'),
      path('buckets', 'M 40 88 L 48 77 H 54 L 46 88 Z M 56 66 L 64 55 H 70 L 62 66 Z M 72 44 L 80 33 H 86 L 78 44 Z', 'accentDim', 'accent'),
      path('head-pulley', 'M 100 30 A 9 9 0 1 1 82 30 A 9 9 0 1 1 100 30 Z', 'none', 'accent'),
      path('motor', 'M 88 8 H 108 V 18 H 88 Z', 'accentDim', 'accent'),
      path('boot', 'M 14 104 H 44 V 116 H 14 Z', 'body', 'outline'),
      path('inlet', 'M 8 110 H 14', 'none', 'outline'),
      path('chute', 'M 102 30 H 120', 'none', 'outline', 3)
    ],
    [
      port('in', 8, 110, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 30, { medium: 'sludge', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  symbol(
    'silo',
    'vessels',
    [
      // 粉料仓（石灰 / 絮凝剂）：立式筒体 + 锥斗 + 支腿 + 顶部进料与底部卸料阀，右侧画料位刻度。
      // 与立式罐（上下都是弧形封头）靠「锥斗 + 支腿」区分。
      path('body', 'M 40 16 H 88 V 72 H 40 Z', 'body'),
      path('cone', 'M 40 72 H 88 L 76 96 H 52 Z', 'body', 'outline'),
      path('inlet', 'M 64 8 V 16', 'none', 'outline'),
      path('inlet-flange', 'M 54 8 H 74', 'none', 'muted'),
      path('level', 'M 82 26 H 88 M 82 38 H 88 M 82 50 H 88 M 82 62 H 88', 'none', 'muted'),
      path('legs', 'M 54 96 V 110 M 74 96 V 110 M 46 110 H 82', 'none', 'muted'),
      path('outlet', 'M 64 96 V 120', 'none', 'outline'),
      path('valve', 'M 56 102 H 72', 'none', 'accent', 3)
    ],
    [
      port('in', 64, 8, { medium: 'process', direction: 'in' }),
      port('out', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  symbol(
    'gas-holder',
    'vessels',
    [
      // 沼气柜：球形储气罐 + 赤道焊缝 + 两侧导轨 + 基础，进气在下、出气在上。
      // 与消化池（穹顶 + 圆柱 + 搅拌）靠「球体 + 导轨」区分。
      path('sphere', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'body'),
      path('seam', 'M 32 60 H 96', 'none', 'muted'),
      // 导轨只画在球体外侧（y=84 处球体半宽 21，x=34/94 已在球外），不穿球心，避免读成圆柱罐。
      path('guides', 'M 34 84 V 112 M 94 84 V 112', 'none', 'muted'),
      path('base', 'M 24 112 H 104', 'none', 'muted', 3),
      path('inlet', 'M 64 92 V 120', 'none', 'outline'),
      path('outlet', 'M 64 28 V 8', 'none', 'outline'),
      path('valve', 'M 56 14 H 72', 'none', 'accent', 3)
    ],
    [
      port('in', 64, 120, { medium: 'gas', direction: 'in' }),
      port('out', 64, 8, { medium: 'gas', direction: 'out' })
    ],
    ['pressure', 'level', 'alarm']
  ),
  symbol(
    'total-phosphorus-meter',
    'instruments',
    [
      // 在线总磷仪：圆表头 + TP 字样 + 下方高温消解块与两只试剂瓶，区别于 COD 的比色池。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'TP', 64, 67),
      path('digester', 'M 46 96 H 82 V 108 H 46 Z', 'accentDim', 'accent'),
      path('digester-coil', 'M 50 102 H 78', 'none', 'warm', 3),
      path('reagent-a', 'M 48 112 H 58 V 120 H 48 Z', 'accentDim', 'accent'),
      path('reagent-b', 'M 70 112 H 80 V 120 H 70 Z', 'accentDim', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'total-nitrogen-meter',
    'instruments',
    [
      // 在线总氮仪：圆表头 + TN 字样 + 下方紫外消解灯管（管内一条波线），区别于总磷的高温消解块。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'TN', 64, 67),
      path('lamp', 'M 40 98 H 88 V 110 H 40 Z', 'accentDim', 'accent'),
      path('lamp-wave', 'M 46 104 Q 50 99 54 104 T 62 104 T 70 104 T 78 104', 'none', 'accent'),
      path('stem', 'M 64 110 V 120', 'none', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'toc-meter',
    'instruments',
    [
      // 在线总有机碳分析仪：圆表头 + TOC 字样 + 下方高温燃烧炉（炉膛内的火焰），
      // 与总磷的高温消解块靠「炉膛 + 火焰」区分，与总氮的紫外灯管完全不同。
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'TOC', 64, 67),
      path('furnace', 'M 46 96 H 82 V 114 H 46 Z', 'body', 'accent'),
      path('flame', 'M 64 100 Q 71 106 64 112 Q 57 106 64 100 Z', 'warm', 'warm'),
      path('stem', 'M 64 114 V 120', 'none', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  symbol(
    'pipe-cap',
    'pipes',
    [
      // 管帽（封头）：管段末端加法兰与半球形盲端，表示管道到此为止的隔离点。
      // 与盲板（两段管之间夹一块实心盘）靠「只有一侧有管、末端是球冠」区分。
      path('pipe', 'M 8 50 H 84 V 78 H 8 Z', 'body'),
      path('flange', 'M 84 42 V 86', 'none', 'outline', 3),
      path('cap', 'M 84 48 Q 108 48 108 64 Q 108 80 84 80 Z', 'body', 'accent'),
      path('bolts', 'M 84 46 H 94 M 84 82 H 94', 'none', 'muted')
    ],
    processEither
  ),
  symbol(
    'pipe-wye',
    'pipes',
    [
      // 斜三通（45° 斜接）：主管直通，支管从主管上以斜角引出，流向箭头分别标出。
      // 与正三通（支管垂直朝上）靠「支管斜出」区分。
      path('main', 'M 8 68 H 120 V 92 H 8 Z', 'body'),
      path('branch', 'M 56 68 L 78 12 H 100 L 78 68 Z', 'body'),
      path('flow', 'M 20 80 H 52 M 96 80 H 108 M 100 74 L 108 80 L 100 86', 'none', 'accent'),
      // 支管口不再画端面线：口沿本身就是切面，多一条斜线只会读成「悬空的短线」。
      path('branch-flow', 'M 70 62 L 86 20 M 80 24 L 86 20 L 88 27', 'none', 'accent')
    ],
    [
      port('in', 8, 80, { medium: 'process', direction: 'both' }),
      port('out', 120, 80, { medium: 'process', direction: 'both' }),
      port('branch', 89, 8, { medium: 'process', direction: 'both' })
    ]
  ),
  symbol(
    'basket-strainer',
    'pipes',
    [
      // 篮式过滤器：管段中间一个立式筒体，筒内是带竖向网纹的滤篮，顶部盖板可开、底部排污。
      // 与 Y 型过滤器（斜置滤筒 + 单条滤网）靠「立式筒体 + 正面滤篮 + 顶盖」区分。
      path('pipe', 'M 8 64 H 36 M 92 64 H 120', 'none', 'outline'),
      path('chamber', 'M 36 36 H 92 V 92 H 36 Z', 'body'),
      path('basket', 'M 44 48 H 84 V 80 H 44 Z', 'none', 'accent'),
      path('mesh', 'M 50 52 V 76 M 58 52 V 76 M 66 52 V 76 M 74 52 V 76', 'none', 'accent'),
      path('cover', 'M 44 28 H 84 V 36 H 44 Z', 'body', 'accent'),
      path('cover-bolts', 'M 48 32 H 80', 'none', 'accent', 2),
      path('drain', 'M 64 92 V 118 M 56 118 H 72', 'none', 'outline')
    ],
    [
      port('in', 8, 64, { medium: 'process', direction: 'both' }),
      port('out', 120, 64, { medium: 'process', direction: 'both' }),
      port('drain', 64, 120, { medium: 'process', direction: 'out' })
    ]
  ),
  symbol(
    'pipe-offset',
    'pipes',
    [
      // 偏移管段（两个 45° 弯头）：进水在低位、出水在高位，中间用斜管段抬高。
      // 与单个弯头（只拐一次）和存水弯（向下绕 U 形）靠「抬高 + 两个拐点」区分。
      path('lower', 'M 8 70 H 44 V 90 H 8 Z', 'body'),
      path('diagonal', 'M 44 70 L 84 28 L 84 48 L 44 90 Z', 'body'),
      path('upper', 'M 84 28 H 120 V 48 H 84 Z', 'body'),
      path('flow', 'M 20 80 H 38 M 56 76 L 76 54 M 96 38 H 108 M 100 32 L 108 38 L 100 44', 'none', 'accent'),
      path('flanges', 'M 14 64 V 96 M 114 22 V 54', 'none', 'muted', 3)
    ],
    processFlow
  ),
  // 针阀：矩形阀体 + 阀座上的 V 形槽 + 一根细锥阀针插进槽里，顶端是扁手轮。
  // 其它阀都用「领结形阀体」，针阀故意用方阀体 + V 形阀座，靠轮廓就能分出「小流量调节」。
  symbol(
    'needle-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
      path('body', 'M 30 46 H 98 V 84 H 30 Z', 'body'),
      path('boss', 'M 56 46 V 34 H 72 V 46', 'body'),
      // V 形阀座：阀针坐进去以后只剩一圈很小的环形流道，这是针阀的核心特征。
      path('seat', 'M 52 76 L 64 58 L 76 76', 'none', 'accent', 3),
      // 阀针：一根细长锥形针，针尖正对 V 槽底。
      path('needle', 'M 61 28 H 67 L 64.6 58 H 63.4 Z', 'accent', 'accent'),
      // 手轮是侧视的扁椭圆 + 中心毂：与闸阀的「横梁 + 两根立柱」拉开距离。
      path('wheel', 'M 82 22 A 18 6 0 1 1 46 22 A 18 6 0 1 1 82 22 Z', 'accentDim', 'accent'),
      path('hub', 'M 69 22 A 5 3 0 1 1 59 22 A 5 3 0 1 1 69 22 Z', 'body', 'accent')
    ],
    processEither
  ),
  // 旋塞阀：阀芯是一只带通孔的锥形塞，通孔与管轴成 45°（图示为节流位）；顶部方头 + 直手柄。
  // 与球阀的「圆球 + 水平通孔」区分：这里是斜孔 + 方头。
  symbol(
    'plug-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
      path('body', 'M 30 44 L 98 84 V 44 L 30 84 Z', 'body'),
      path('plug', 'M 79 64 A 15 15 0 1 1 49 64 A 15 15 0 1 1 79 64 Z', 'accentDim', 'accent'),
      path('bore', 'M 53 53 L 75 75', 'none', 'body', 5),
      path('stem', 'M 64 49 V 34', 'none', 'outline'),
      path('head', 'M 56 28 H 72 V 34 H 56 Z', 'accentDim', 'accent'),
      path('handle', 'M 40 22 H 88 V 28 H 40 Z', 'accentDim', 'accent')
    ],
    processEither
  ),
  // 隔膜阀：阀体中部是抬起的弧形堰，一片厚厚的橡胶隔膜压在堰顶断流；手轮是扁平的椭圆（不是辐条轮）。
  // 与截止阀的「圆盘阀座 + 弧线手轮」区分：这里是「堰 + 整片隔膜」。
  symbol(
    'diaphragm-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
      path('body', 'M 30 44 L 98 84 V 44 L 30 84 Z', 'body'),
      path('weir', 'M 36 84 H 50 Q 64 62 78 84 H 92', 'none', 'accent', 3),
      // 隔膜是被阀盖压紧的一整片橡胶，横贯阀体；压下去就压在堰顶上断流。
      path('diaphragm', 'M 36 56 H 92', 'none', 'accent', 6),
      path('bonnet', 'M 52 30 H 76 V 40 H 52 Z', 'accentDim', 'accent'),
      path('stem', 'M 64 40 V 56', 'none', 'outline'),
      path('wheel', 'M 82 24 A 18 6 0 1 1 46 24 A 18 6 0 1 1 82 24 Z', 'accentDim', 'accent'),
      path('hub', 'M 69 24 A 5 3 0 1 1 59 24 A 5 3 0 1 1 69 24 Z', 'body', 'accent')
    ],
    processEither
  ),
  // 角阀：整只阀体就是一段 90° 弯头，进水平、出竖直；阀盖与手轮装在弯头外侧。
  // 与球阀 / 截止阀的直通阀体区分：两个接口在相邻两边，而不是同一直线的两端。
  symbol(
    'angle-valve',
    'valves',
    [
      // L 形阀体：水平进口在下、竖直出口在上，拐角处是整块阀体（不是两根管子拼起来）。
      path('body', 'M 8 54 H 36 V 8 H 56 V 74 H 8 Z', 'body'),
      path('flanges', 'M 14 48 V 80 M 40 14 H 64', 'none', 'muted', 3),
      // 阀盖装在立管外侧、正对弯头，阀杆水平伸出 —— 角阀的判据是「执行器与出口垂直」。
      path('bonnet', 'M 56 32 H 72 V 50 H 56 Z', 'accentDim', 'accent'),
      path('stem', 'M 72 41 H 84', 'none', 'accent', 3),
      // 手轮紧贴阀杆末端并带中心毂：空心椭圆离得远会被读成「阀体旁边的小球」。
      path('wheel', 'M 100 30 A 9 11 0 1 1 100 52 A 9 11 0 1 1 100 30 Z', 'accentDim', 'accent'),
      path('hub', 'M 87 38 A 4 3 0 1 1 79 38 A 4 3 0 1 1 87 38 Z', 'body', 'accent')
    ],
    [
      port('in', 8, 68, { medium: 'process', direction: 'in' }),
      port('out', 52, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  // 刀闸阀：对夹式薄阀体（两条竖板夹住管道），闸板下端是斜刀刃；顶部是紧凑的方形执行器。
  // 与楔形闸阀（菱形阀体 + 长丝杠 + 横梁手轮）靠「薄体 + 斜刃 + 无横梁」区分。
  symbol(
    'knife-gate-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 40 M 88 64 H 120'),
      path('body', 'M 40 38 H 88 V 90 H 40 Z', 'body'),
      path('blade', 'M 52 22 H 76 V 62 L 64 76 L 52 62 Z', 'accentDim', 'accent'),
      path('seat', 'M 44 62 H 84', 'none', 'accent', 3),
      path('stem', 'M 64 22 V 14', 'none', 'outline'),
      path('actuator', 'M 46 4 H 82 V 14 H 46 Z', 'accentDim', 'accent')
    ],
    processEither
  ),
  // 电动蝶阀：蝶板 + 短阀杆 + 顶部电机箱（侧面散热筋），没有手柄。
  // 与手动蝶阀只差执行器；与电动闸阀靠「斜蝶板 vs 竖直闸板」区分。
  symbol(
    'motorized-butterfly-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 30 M 98 64 H 120'),
      path('body', 'M 30 42 L 98 86 V 42 L 30 86 Z', 'body'),
      path('disc', 'M 54 46 L 74 82', 'none', 'accentDim', 5),
      path('shaft', 'M 64 46 V 34', 'none', 'outline'),
      path('motor', 'M 44 14 H 84 V 34 H 44 Z', 'accentDim', 'accent'),
      path('fins', 'M 52 18 V 30 M 60 18 V 30 M 68 18 V 30 M 76 18 V 30', 'none', 'muted')
    ],
    processEither
  ),
  // 浮球阀：阀体 + 连杆 + 浮球，靠池内液位带动连杆启闭；浮球挂在阀后下方，不挡出水管。
  symbol(
    'float-valve',
    'valves',
    [
      path('pipe', 'M 8 64 H 30 M 88 64 H 120'),
      path('body', 'M 30 44 L 88 84 V 44 L 30 84 Z', 'body'),
      path('pivot', 'M 72 48 A 5 5 0 1 1 62 48 A 5 5 0 1 1 72 48 Z', 'accentDim', 'accent'),
      path('lever', 'M 72 52 L 98 78', 'none', 'accent', 3),
      path('ball', 'M 112 90 A 12 12 0 1 1 88 90 A 12 12 0 1 1 112 90 Z', 'body', 'accent')
    ],
    processEither
  ),
  // 加药撬：底座 + 溶药箱（右侧磁翻板液位管）+ 计量泵 + 泵前泵后管路，整台装置可整体吊装。
  // 与单个加药罐、单台计量泵区分：同一个底座上同时有罐、泵和接管。
  symbol(
    'chemical-dosing-skid',
    'treatment',
    [
      path('skid', 'M 10 104 H 118 V 114 H 10 Z', 'body'),
      path('tank', 'M 14 32 H 52 V 104 H 14 Z', 'body'),
      path('liquid', 'M 18 58 H 48 V 100 H 18 Z', 'accentDim', 'none'),
      path('lid', 'M 12 26 H 54 V 32 H 12 Z', 'accentDim', 'accent'),
      path('gauge', 'M 52 44 H 62 V 92 H 52 Z', 'none', 'accent'),
      path('ticks', 'M 62 52 H 68 M 62 64 H 68 M 62 76 H 68', 'none', 'muted'),
      path('pump', 'M 72 76 H 96 V 100 H 72 Z', 'body'),
      path('head', 'M 96 80 H 108 V 96 H 96 Z', 'accentDim', 'accent'),
      path('suction', 'M 46 88 H 72', 'none', 'outline', 3),
      path('discharge', 'M 108 88 H 116 V 16 H 120', 'none', 'outline', 3),
      path('fill', 'M 32 26 V 8', 'none', 'outline'),
      path('flange', 'M 22 8 H 42', 'none', 'muted', 3)
    ],
    [
      port('in', 32, 8, { medium: 'chemical', direction: 'in' }),
      port('out', 120, 16, { medium: 'chemical', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  // 污泥干化机：卧式圆筒壳体 + 内部桨叶轴 + 端部减速电机 + 蒸汽夹套，出泥与冷凝水分开。
  // 与带式脱水机（两条滤带 + 压辊）、板框压滤机（主梁 + 滤板组）靠「圆筒 + 夹套」区分。
  symbol(
    'sludge-dryer',
    'treatment',
    [
      path('inlet', 'M 8 56 H 26 V 72 H 8 Z', 'body'),
      path('shell', 'M 26 44 H 78 A 20 20 0 0 1 78 84 H 26 A 20 20 0 0 1 26 44 Z', 'body'),
      // 夹套：筒体上下各一条外偏线，表示筒外还有一层蒸汽夹套（不是内部隔板）。
      path('jacket', 'M 26 38 H 76 M 26 90 H 76', 'none', 'muted'),
      path('sections', 'M 44 44 V 84 M 62 44 V 84', 'none', 'muted'),
      // 内部是空心桨叶轴：一条中心轴 + 三道横向桨叶，读成「带桨叶的转轴」而不是火焰。
      path('shaft', 'M 30 64 H 74', 'none', 'accent'),
      path('paddles', 'M 38 54 V 74 M 50 54 V 74 M 62 54 V 74', 'none', 'accent', 3),
      path('motor', 'M 100 52 H 120 V 76 H 100 Z', 'accentDim', 'accent'),
      path('coupling', 'M 96 64 H 100', 'none', 'accent', 3),
      path('steam', 'M 34 38 V 16', 'none', 'outline'),
      path('steam-flange', 'M 24 16 H 44', 'none', 'muted', 3),
      path('condensate', 'M 74 84 V 112 M 66 112 H 82', 'none', 'warm'),
      path('cake', 'M 40 84 V 112 M 32 112 H 48', 'none', 'outline', 3)
    ],
    [
      port('in', 8, 64, { medium: 'sludge', direction: 'in' }),
      port('cake', 40, 120, { medium: 'sludge', direction: 'out' }),
      port('steam', 34, 8, { medium: 'process', direction: 'in' }),
      port('condensate', 76, 120, { medium: 'process', direction: 'out' })
    ],
    ['running', 'temperature', 'alarm']
  ),
  // 生物滤池：池体 + 上部清水层 + 球形滤料层（空心圆）+ 承托层 + 底部曝气支管，另有底部进气口。
  // 与砂滤池（实心砂粒 + 砾石承托 + 反冲洗槽）靠「空心球滤料 + 曝气支管 + 进气口」区分。
  symbol(
    'biofilter',
    'treatment',
    [
      path('shell', 'M 18 32 H 110 V 100 H 18 Z', 'body'),
      path('rim', 'M 12 32 H 116', 'none', 'outline', 3),
      path('water', 'M 22 44 H 106 V 60 H 22 Z', 'accentDim', 'none'),
      path('surface', 'M 22 44 H 106', 'none', 'accent', 3),
      path('media-top', 'M 22 60 H 106', 'none', 'outline'),
      path('media', 'M 40 68 A 4 4 0 1 1 32 68 A 4 4 0 1 1 40 68 Z M 56 68 A 4 4 0 1 1 48 68 A 4 4 0 1 1 56 68 Z M 72 68 A 4 4 0 1 1 64 68 A 4 4 0 1 1 72 68 Z M 88 68 A 4 4 0 1 1 80 68 A 4 4 0 1 1 88 68 Z M 104 68 A 4 4 0 1 1 96 68 A 4 4 0 1 1 104 68 Z M 48 78 A 4 4 0 1 1 40 78 A 4 4 0 1 1 48 78 Z M 64 78 A 4 4 0 1 1 56 78 A 4 4 0 1 1 64 78 Z M 80 78 A 4 4 0 1 1 72 78 A 4 4 0 1 1 80 78 Z M 96 78 A 4 4 0 1 1 88 78 A 4 4 0 1 1 96 78 Z', 'none', 'accent'),
      path('media-bottom', 'M 22 84 H 106', 'none', 'outline'),
      path('support', 'M 30 90 H 98 M 38 90 V 96 M 64 90 V 96 M 90 90 V 96', 'none', 'muted'),
      path('air', 'M 24 96 H 104', 'none', 'accent', 3),
      path('air-in', 'M 8 96 H 24', 'none', 'outline', 3),
      path('stubs', 'M 8 50 H 18 M 110 52 H 120', 'none', 'outline')
    ],
    [
      port('in', 8, 50, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 52, { medium: 'process', direction: 'out' }),
      port('air', 8, 96, { medium: 'air', direction: 'in' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  // 洗涤塔（湿式洗涤器）：圆顶塔身 + 顶部喷淋层 + 中部填料层 + 底部循环槽与外置循环泵，气体下进上出。
  // 与除臭塔（方形塔体 + 三层填料 + 顶部风机箱）靠「圆顶塔身 + 外置循环泵管路」区分。
  symbol(
    'wet-scrubber',
    'treatment',
    [
      path('shell', 'M 40 30 Q 40 18 64 18 Q 88 18 88 30 V 96 H 40 Z', 'body'),
      path('sump', 'M 44 76 H 84 V 94 H 44 Z', 'accentDim', 'none'),
      path('sump-line', 'M 40 76 H 88', 'none', 'accent', 3),
      path('spray', 'M 48 34 H 80', 'none', 'accent', 3),
      path('drops', 'M 52 38 V 46 M 60 38 V 46 M 68 38 V 46 M 76 38 V 46', 'none', 'accent'),
      path('packing-a', 'M 44 54 H 84', 'none', 'accent'),
      path('packing-b', 'M 44 70 H 84', 'none', 'accent'),
      // 填料层内部用 X 形纹（规整填料），不是单向斜线 —— 单向斜线缩小后会被读成裂纹。
      path('packing-marks', 'M 50 58 L 58 66 M 58 58 L 50 66 M 70 58 L 78 66 M 78 58 L 70 66', 'none', 'muted'),
      path('gas-in', 'M 8 86 H 40', 'none', 'outline', 3),
      path('gas-out', 'M 64 8 V 18', 'none', 'outline', 3),
      path('circulation', 'M 84 90 H 100 V 30 H 82', 'none', 'accent'),
      path('pump', 'M 92 82 H 108 V 96 H 92 Z', 'accentDim', 'accent'),
      path('base', 'M 34 96 H 96', 'none', 'muted')
    ],
    [
      port('in', 8, 86, { medium: 'gas', direction: 'in' }),
      port('out', 64, 8, { medium: 'gas', direction: 'out' })
    ],
    ['level', 'running', 'alarm']
  ),
  // 反渗透撬：三排卧式膜壳（带膜元件分界）+ 左端进水集管 + 高压泵 + 右端产水集管，浓水从下部排出。
  // 与滤池（池体 + 滤料层）区分：这里是「多根压力膜壳 + 集管的成套撬块」，没有池体。
  symbol(
    'ro-skid',
    'treatment',
    [
      path('skid', 'M 8 100 H 118 V 110 H 8 Z', 'body'),
      path('vessel-a', 'M 30 28 H 92 A 8 8 0 0 1 92 44 H 30 A 8 8 0 0 1 30 28 Z', 'body'),
      path('vessel-b', 'M 30 50 H 92 A 8 8 0 0 1 92 66 H 30 A 8 8 0 0 1 30 50 Z', 'body'),
      path('vessel-c', 'M 30 72 H 92 A 8 8 0 0 1 92 88 H 30 A 8 8 0 0 1 30 72 Z', 'body'),
      path('seams', 'M 48 28 V 44 M 48 50 V 66 M 48 72 V 88 M 74 28 V 44 M 74 50 V 66 M 74 72 V 88', 'none', 'muted'),
      path('feed', 'M 20 36 V 80', 'none', 'outline', 3),
      path('feed-branches', 'M 20 36 H 30 M 20 58 H 30 M 20 80 H 30', 'none', 'outline'),
      path('pump', 'M 8 74 H 20 V 98 H 8 Z', 'accentDim', 'accent'),
      path('permeate', 'M 92 36 H 104 M 92 58 H 104 M 92 80 H 104 M 104 80 V 16 H 120', 'none', 'accent'),
      path('brine', 'M 64 88 V 120', 'none', 'outline', 3)
    ],
    [
      port('in', 8, 86, { medium: 'process', direction: 'in' }),
      port('out', 120, 16, { medium: 'process', direction: 'out' }),
      port('brine', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['pressure', 'running', 'alarm']
  ),
  // 硅酸根分析仪：圆表头 + 蛇形显色反应盘管 + 比色池，取样水从池底进出。
  // 与 COD（直管比色池 + 水平光路）靠「蛇形盘管」区分。
  symbol(
    'silica-meter',
    'instruments',
    [
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'SiO2', 64, 67),
      path('coil', 'M 44 96 H 72 V 104 H 48 V 112 H 72 V 118', 'none', 'accent'),
      path('cell', 'M 82 100 H 94 V 118 H 82 Z', 'accentDim', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 硬度计：圆表头 + 滴定管（带刻度与旋塞侧臂），靠「滴定」表达总硬度测定。
  // 与在线电极类仪表（细杆探头 / 平底传感面）区分：这里是一支玻璃滴定管。
  symbol(
    'hardness-meter',
    'instruments',
    [
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'TH', 64, 67),
      // 滴定管是等宽玻璃直管，只有最下端收成尖嘴；缩放后仍是一根管，不会读成倒三角。
      path('burette', 'M 58 88 H 70 V 106 H 58 Z', 'body', 'accent'),
      path('tip', 'M 60 106 H 68 L 64 118 Z', 'body', 'accent'),
      path('scale', 'M 60 92 H 65 M 60 97 H 65 M 60 102 H 65', 'none', 'muted'),
      // 旋塞（侧臂）：滴定管下部两侧各伸出一小段，是滴定管的判据特征。
      path('cocks', 'M 50 102 H 58 M 70 102 H 78', 'none', 'accent', 3),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 硫化氢检测仪：圆表头 + 扩散式进气头（横向格栅），没有浸入式探头 —— 它是抽气 / 扩散采样。
  // 与电极类仪表靠「格栅进气头」区分，格栅只画横向三道，避免读成梯子。
  symbol(
    'h2s-meter',
    'instruments',
    [
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'H2S', 64, 67),
      path('head', 'M 44 98 H 84 V 114 H 44 Z', 'body', 'accent'),
      path('grille', 'M 50 102 H 78 M 50 106 H 78 M 50 110 H 78', 'none', 'muted'),
      path('stem', 'M 64 114 V 120', 'none', 'accent'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 油分仪：圆表头 + 卧式测量池（上层油膜 + 下层水样）+ 两侧紫外光源，油膜用暖色区分水相。
  symbol(
    'oil-in-water-meter',
    'instruments',
    [
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'OIL', 64, 67),
      path('cell', 'M 40 96 H 88 V 116 H 40 Z', 'body'),
      path('oil', 'M 44 96 H 84 V 103 H 44 Z', 'warm', 'none'),
      path('water', 'M 44 103 H 84 V 112 H 44 Z', 'accentDim', 'none'),
      path('lamp', 'M 30 106 H 40 M 88 106 H 98', 'none', 'accent', 3),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 氟离子分析仪：圆表头 + 晶体膜电极（平底 + 斜切晶片）+ 旁边的小取样杯。
  // 与 pH / ORP 的尖头玻璃电极区分：这里是「平底晶片 + 取样杯」。
  symbol(
    'fluoride-meter',
    'instruments',
    [
      path('body', 'M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z', 'body'),
      path('ring', 'M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z', 'none', 'muted'),
      text('name', 'F-', 64, 67),
      path('electrode', 'M 40 98 H 56 V 108 H 40 Z', 'body', 'accent'),
      path('crystal', 'M 36 108 H 60 L 56 114 H 40 Z', 'accentDim', 'accent'),
      path('beaker', 'M 74 100 H 94 V 118 H 74 Z', 'none', 'muted'),
      path('sample', 'M 77 108 H 91 V 115 H 77 Z', 'accentDim', 'none'),
      path('cable', 'M 64 20 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 加药日用罐：塑料立式方罐 + 顶部加药口 + 侧装磁翻板液位管（带刻度）+ 底部出液。
  // 与立式钢罐（带封头曲线与液面波）区分：方罐 + 平盖 + 外挂液位管。
  symbol(
    'chemical-day-tank',
    'vessels',
    [
      path('body', 'M 26 30 H 94 V 98 H 26 Z', 'body'),
      path('liquid', 'M 30 58 H 90 V 94 H 30 Z', 'accentDim', 'none'),
      path('lid', 'M 22 24 H 98 V 30 H 22 Z', 'accentDim', 'accent'),
      path('gauge', 'M 94 42 H 104 V 90 H 94 Z', 'none', 'accent'),
      path('ticks', 'M 104 50 H 110 M 104 62 H 110 M 104 74 H 110', 'none', 'muted'),
      path('fill', 'M 60 24 V 8', 'none', 'outline'),
      path('fill-flange', 'M 50 8 H 70', 'none', 'muted', 3),
      path('outlet', 'M 60 98 V 120', 'none', 'outline', 3)
    ],
    [
      port('in', 60, 8, { medium: 'chemical', direction: 'in' }),
      port('out', 60, 120, { medium: 'chemical', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  // 污泥料斗：上口带格栅的梯形斗 + 支腿 + 底部螺旋出料，靠「上宽下窄 + 顶部格栅」与粉料仓区分。
  symbol(
    'sludge-hopper',
    'vessels',
    [
      path('hopper', 'M 20 34 H 108 L 84 88 H 44 Z', 'body'),
      path('rim', 'M 14 34 H 114', 'none', 'outline', 3),
      path('grille', 'M 36 34 V 44 M 52 34 V 44 M 68 34 V 44 M 84 34 V 44 M 100 34 V 44 M 30 44 H 100', 'none', 'muted'),
      path('legs', 'M 48 88 V 104 M 80 88 V 104 M 40 104 H 88', 'none', 'muted'),
      path('screw', 'M 44 88 H 100 V 98 H 44 Z', 'body'),
      path('screw-axis', 'M 48 93 H 96', 'none', 'accent'),
      path('outlet', 'M 100 93 H 120', 'none', 'outline', 3)
    ],
    [
      port('in', 64, 8, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 93, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  // 水封罐：立式罐 + 液面 + 插入液面以下的进气管（防回火）+ 顶部出气 + 底部排空。
  // 与普通立式罐区分：进气管一直插到液面以下，这是沼气系统水封的判据形状。
  symbol(
    'water-seal-tank',
    'vessels',
    [
      path('body', 'M 34 34 H 94 V 100 H 34 Z', 'body'),
      path('liquid', 'M 38 62 H 90 V 96 H 38 Z', 'accentDim', 'none'),
      path('surface', 'M 38 62 H 90', 'none', 'accent', 3),
      path('dip', 'M 64 8 V 84', 'none', 'outline', 4),
      path('dip-bell', 'M 56 84 H 72', 'none', 'muted', 3),
      path('outlet', 'M 88 34 V 8', 'none', 'outline', 3),
      path('drain', 'M 52 100 V 112 M 44 112 H 60', 'none', 'warm'),
      path('rim', 'M 30 34 H 98', 'none', 'outline', 3)
    ],
    [
      port('in', 64, 8, { medium: 'gas', direction: 'in' }),
      port('out', 88, 8, { medium: 'gas', direction: 'out' }),
      port('drain', 52, 120, { medium: 'process', direction: 'out' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  // 卧式离心脱水机：转鼓 + 右端锥段 + 主/辅双驱动 + 出泥与分离液两个出口。
  // 与带式脱水机（滤带 + 压辊）、板框压滤机（主梁 + 滤板）靠「锥形转鼓 + 双驱动」区分。
  symbol(
    'sludge-centrifuge',
    'machines',
    [
      path('bowl', 'M 24 46 H 84 L 106 64 L 84 82 H 24 A 18 18 0 0 1 24 46 Z', 'body'),
      path('scroll-drive', 'M 8 50 H 24 V 78 H 8 Z', 'accentDim', 'accent'),
      path('main-drive', 'M 106 52 H 122 V 76 H 106 Z', 'accentDim', 'accent'),
      path('cover', 'M 24 40 H 84', 'none', 'muted'),
      path('feed', 'M 34 46 V 8', 'none', 'outline', 3),
      path('cake', 'M 92 76 V 120 M 84 104 H 100', 'none', 'accent', 3),
      path('centrate', 'M 44 82 V 120 M 36 108 H 52', 'none', 'warm')
    ],
    [
      port('in', 34, 8, { medium: 'sludge', direction: 'in' }),
      port('cake', 92, 120, { medium: 'sludge', direction: 'out' }),
      port('centrate', 44, 120, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  // 柱塞泵：电机 + 减速箱 + 外露柱塞 + 液力端，吸入在下、排出在上。
  // 与隔膜计量泵（隔膜头 + 调节手轮）靠「外露柱塞 + 卧式长机身」区分。
  symbol(
    'plunger-pump',
    'machines',
    [
      path('base', 'M 10 88 H 118 V 96 H 10 Z', 'body'),
      path('motor', 'M 10 44 H 34 V 84 H 10 Z', 'accentDim', 'accent'),
      path('fins', 'M 16 50 V 78 M 22 50 V 78 M 28 50 V 78', 'none', 'muted'),
      path('coupling', 'M 34 60 H 44 V 72 H 34 Z', 'accentDim', 'accent'),
      path('crank', 'M 44 40 H 76 V 88 H 44 Z', 'body'),
      path('plunger', 'M 76 60 H 92 V 72 H 76 Z', 'accent', 'accent'),
      path('head', 'M 92 42 H 112 V 88 H 92 Z', 'body'),
      path('suction', 'M 100 88 V 120', 'none', 'outline', 3),
      path('discharge', 'M 108 42 V 20 H 120', 'none', 'outline', 3),
      path('flanges', 'M 92 112 H 108 M 102 14 H 120', 'none', 'muted', 3)
    ],
    [
      port('in', 100, 120, { medium: 'process', direction: 'in' }),
      port('out', 120, 20, { medium: 'process', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  // 皮带输送机：倾斜皮带 + 头尾滚筒 + 上托辊 + 支腿 + 头部驱动，物料沿皮面向斜上方输送。
  // 与螺旋输送机（封闭槽 + 螺旋叶片）靠「敞开的皮带 + 端部滚筒」区分。
  symbol(
    'belt-conveyor',
    'machines',
    [
      path('belt-outer', 'M 16 92 L 104 32', 'none', 'outline', 14),
      path('belt-inner', 'M 16 92 L 104 32', 'none', 'body', 8),
      path('head', 'M 114 32 A 10 10 0 1 1 94 32 A 10 10 0 1 1 114 32 Z', 'body', 'outline'),
      path('tail', 'M 26 92 A 10 10 0 1 1 6 92 A 10 10 0 1 1 26 92 Z', 'body', 'outline'),
      path('idlers', 'M 40 76 V 86 M 60 62 V 72 M 80 48 V 58', 'none', 'muted'),
      path('legs', 'M 34 88 V 108 M 66 66 V 108 M 98 44 V 108', 'none', 'outline'),
      path('base', 'M 24 108 H 108', 'none', 'muted'),
      path('drive', 'M 100 8 H 122 V 26 H 100 Z', 'accentDim', 'accent'),
      path('coupling', 'M 106 26 V 32', 'none', 'accent', 3),
      path('material', 'M 40 80 L 46 72 M 54 72 L 60 64 M 68 64 L 74 56 M 82 56 L 88 48', 'none', 'warm', 4),
      path('chute', 'M 10 56 H 28 V 84 H 10 Z', 'none', 'outline'),
      path('feed', 'M 18 56 V 48', 'none', 'outline', 3)
    ],
    [
      port('in', 18, 48, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 30, { medium: 'sludge', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  // 检查井（剖面）：井盖 + 井筒两侧壁 + 进出水管 + 井底流槽与积水，用于排水管网节点。
  // 与三通 / 弯头等管件区分：它表达的是「能进人检修的井」，不是一个接头。
  symbol(
    'pipe-inspection-chamber',
    'pipes',
    [
      path('ground', 'M 12 24 H 116', 'none', 'muted', 3),
      path('cover', 'M 46 16 H 82 V 24 H 46 Z', 'accentDim', 'accent'),
      // 井筒是两道实体井壁夹出的中空竖井；用粗描边画会变成两条灰色宽带，把井内空间吃掉。
      path('shaft', 'M 46 24 H 52 V 92 H 46 Z M 76 24 H 82 V 92 H 76 Z', 'body'),
      path('base', 'M 38 92 H 90 V 102 H 38 Z', 'body'),
      // 井底流槽：半圆弧，进水从左侧管贴壁落下、沿流槽导向出水管。
      path('invert', 'M 46 86 Q 64 98 82 86', 'none', 'accent', 3),
      path('water', 'M 50 90 Q 64 99 78 90 V 96 H 50 Z', 'accentDim', 'none'),
      // 爬梯：三道横挡 + 两根立杆。等距横挡在检查井里正是「爬梯」语义，这里要的就是它。
      path('ladder', 'M 59 30 V 84 M 69 30 V 84 M 59 42 H 69 M 59 56 H 69 M 59 70 H 69', 'none', 'muted'),
      path('pipe-in', 'M 8 68 H 46', 'none', 'outline', 8),
      path('pipe-out', 'M 82 76 H 120', 'none', 'outline', 8)
    ],
    [
      port('in', 8, 66, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 74, { medium: 'sewage', direction: 'out' })
    ]
  ),
  // 倒虹吸：两端水平管 + 中间下沉的 U 形管段，正上方是它跨越的障碍（河渠 / 管廊）。
  // 与存水弯靠「跨越障碍物 + 两端水平」区分：存水弯是两头竖直、只有水封。
  symbol(
    'pipe-siphon',
    'pipes',
    [
      path('pipe-outer', 'M 8 18 H 32 V 96 H 96 V 18 H 120', 'none', 'outline', 18),
      path('pipe-inner', 'M 8 18 H 32 V 96 H 96 V 18 H 120', 'none', 'body', 10),
      path('obstacle', 'M 44 40 H 84 V 54 H 44 Z', 'none', 'muted'),
      path('hatch', 'M 48 44 L 56 52 M 60 44 L 68 52 M 72 44 L 80 52', 'none', 'muted'),
      path('flow-down', 'M 40 46 V 70 M 36 64 L 40 70 L 44 64', 'none', 'accent'),
      path('flow-up', 'M 88 70 V 46 M 84 52 L 88 46 L 92 52', 'none', 'accent'),
      path('flanges', 'M 14 10 V 26 M 114 10 V 26', 'none', 'muted', 3)
    ],
    [
      port('in', 8, 18, { medium: 'process', direction: 'in' }),
      port('out', 120, 18, { medium: 'process', direction: 'out' })
    ]
  ),
  // 取样口：主管上的取样支管 + 取样球阀 + 取样杯，用来接瞬时样。
  // 与排空口 / 排气阀区分：它末端是杯子，不是排放口或浮球。
  symbol(
    'pipe-sampler',
    'pipes',
    [
      path('main', 'M 8 36 H 120 V 56 H 8 Z', 'body'),
      path('branch', 'M 40 56 V 72', 'none', 'outline', 8),
      path('valve', 'M 30 72 H 52 V 88 H 30 Z', 'body'),
      path('ball', 'M 48 80 A 7 7 0 1 1 34 80 A 7 7 0 1 1 48 80 Z', 'accentDim', 'accent'),
      path('handle', 'M 41 72 V 64 H 52', 'none', 'accent', 3),
      path('spout', 'M 41 88 V 96', 'none', 'outline', 3),
      path('cup', 'M 30 100 H 54 V 118 H 30 Z', 'body', 'accent'),
      path('sample', 'M 33 108 H 51 V 116 H 33 Z', 'accentDim', 'none')
    ],
    [
      port('in', 8, 46, { medium: 'process', direction: 'both' }),
      port('out', 120, 46, { medium: 'process', direction: 'both' })
    ]
  ),
  // 鞍型三通（鞍型接管）：在既有主管上开孔接出的鞍形卡子 + 竖直小口径支管，用于不停水接管。
  // 与等径三通区分：卡子包在主管外侧，支管口径更小。
  symbol(
    'pipe-saddle',
    'pipes',
    [
      path('main', 'M 8 78 H 120 V 100 H 8 Z', 'body'),
      path('saddle', 'M 40 68 H 88 V 82 H 40 Z', 'accentDim', 'accent'),
      path('clamp', 'M 36 68 V 84 M 92 68 V 84', 'none', 'accent', 3),
      path('branch-outer', 'M 64 8 V 68', 'none', 'outline', 16),
      path('branch-inner', 'M 64 8 V 68', 'none', 'body', 9),
      path('flange', 'M 52 20 H 76', 'none', 'muted', 3),
      path('flow', 'M 20 89 H 44 M 88 89 H 112', 'none', 'accent')
    ],
    [
      port('in', 8, 89, { medium: 'process', direction: 'both' }),
      port('out', 120, 89, { medium: 'process', direction: 'both' }),
      port('branch', 64, 8, { medium: 'process', direction: 'out' })
    ]
  ),
  // 水环真空泵：圆泵壳 + 偏心叶轮（转子中心偏上）+ 壳底那条月牙形水环 + 顶部进 / 出气管。
  // 与离心泵（叶轮居中、蜗壳出口在壳体切线）靠「叶轮偏心 + 底部水环月牙 + 双顶接管」区分；
  // 不用卧式长筒，否则会被读成卧式储罐。
  symbol(
    'vacuum-pump',
    'machines',
    [
      // 卧式筒体 + 两端端盖 + 中间分型法兰：这是「机组」的形体；
      // 正圆单壳会被读成球罐（本库已有 gas-holder），大圆角卧罐会被读成卧式储罐。
      path('shell', 'M 22 40 H 96 V 88 H 22 Z', 'body'),
      path('end-a', 'M 22 34 V 94', 'none', 'outline', 3),
      path('end-b', 'M 96 34 V 94', 'none', 'outline', 3),
      path('split', 'M 62 34 V 94', 'none', 'muted', 3),
      // 偏心叶轮 + 壳底水环月牙：叶轮中心比壳体中心高，两者之间就是水环工作腔。
      path('impeller', 'M 76 60 A 16 16 0 1 1 44 60 A 16 16 0 1 1 76 60 Z', 'none', 'accent', 3),
      path('hub', 'M 66 60 A 6 6 0 1 1 54 60 A 6 6 0 1 1 66 60 Z', 'body', 'accent'),
      path('blades', 'M 60 60 V 46 M 60 60 L 49 66 M 60 60 L 71 66', 'none', 'accent', 3),
      path('water-ring', 'M 30 84 Q 60 96 90 84', 'none', 'accent', 4),
      path('gas-in', 'M 40 40 V 18', 'none', 'outline', 6),
      path('gas-in-flange', 'M 30 18 H 50', 'none', 'muted', 4),
      path('gas-out', 'M 80 40 V 18', 'none', 'outline', 6),
      path('gas-out-flange', 'M 70 18 H 90', 'none', 'muted', 4),
      // 右侧轴承座 + 电机：真空泵是「泵壳 + 轴承座 + 电机」的机组，光画圆壳会被读成球罐。
      path('bearing', 'M 96 54 H 104 V 74 H 96 Z', 'accentDim', 'accent'),
      path('coupling', 'M 104 60 H 110 V 68 H 104 Z', 'body', 'outline'),
      path('motor', 'M 110 50 H 122 V 78 H 110 Z', 'body', 'outline'),
      path('motor-fins', 'M 114 54 V 74 M 118 54 V 74', 'none', 'muted'),
      path('seal-water', 'M 60 88 V 104', 'none', 'outline', 4),
      path('base', 'M 22 104 H 122', 'none', 'muted', 3)
    ],
    [
      port('in', 40, 8, { medium: 'air', direction: 'in' }),
      port('out', 88, 8, { medium: 'air', direction: 'out' }),
      port('water', 64, 120, { medium: 'process', direction: 'in' })
    ]
  ),
  // 立式长轴泵（深井 / 取水泵）：顶部电机 + 细长泵轴 + 下部泵段与吸水喇叭口，出水在轴上段侧向接出。
  // 与潜污泵（泵体浸没、顶部吊装出口）靠「地面电机 + 长轴 + 底部喇叭口」区分。
  symbol(
    'vertical-turbine-pump',
    'machines',
    [
      // 水面线：电机在池顶地面以上，长轴穿过水面、泵段沉在水下 —— 这是深井 / 取水泵的判据，
      // 不加水面时整台泵会被读成一根路灯。
      path('water', 'M 4 60 H 124 V 122 H 4 Z', 'accentDim', 'none'),
      path('water-line', 'M 4 60 H 124', 'none', 'accent', 3),
      path('motor', 'M 46 4 H 82 V 26 H 46 Z', 'accentDim', 'accent'),
      path('motor-fins', 'M 54 8 V 22 M 64 8 V 22 M 74 8 V 22', 'none', 'body'),
      path('motor-top', 'M 58 4 V 0', 'none', 'muted', 3),
      path('column-outer', 'M 64 26 V 84', 'none', 'outline', 16),
      path('column-inner', 'M 64 26 V 84', 'none', 'body', 8),
      path('discharge-outer', 'M 66 40 H 116', 'none', 'outline', 16),
      path('discharge-inner', 'M 66 40 H 116', 'none', 'body', 8),
      path('flange', 'M 110 30 V 50', 'none', 'muted', 3),
      path('bowl', 'M 44 84 H 84 V 104 H 44 Z', 'body'),
      path('bowl-ribs', 'M 44 92 H 84 M 44 98 H 84', 'none', 'muted'),
      path('bell', 'M 44 104 H 84 L 92 120 H 36 Z', 'accentDim', 'accent'),
      path('strainer', 'M 40 114 H 88', 'none', 'body', 3)
    ],
    [
      port('in', 64, 120, { medium: 'process', direction: 'in' }),
      port('out', 120, 42, { medium: 'process', direction: 'out' })
    ]
  ),
  // 螺旋压榨机：卧式滤筒 + 螺旋叶片 + 末端锥形排料段，滤液从筒底排出、泥饼从锥口挤出。
  // 与螺旋输送机（敞口 U 形槽 + 无锥段）靠「闭口筒体 + 锥形压榨段 + 滤液口」区分。
  symbol(
    'screw-press',
    'machines',
    [
      path('drive', 'M 8 48 H 26 V 80 H 8 Z', 'accentDim', 'accent'),
      path('drive-fins', 'M 12 54 V 74 M 18 54 V 74', 'none', 'body'),
      path('drum', 'M 26 32 H 84 V 96 H 26 Z', 'body'),
      // 末端锥形压榨段：梯形上下收紧，泥饼从最窄的锥口挤出（矩形 + 三角头都会被读成流向箭头）。
      path('cone', 'M 84 32 H 94 L 110 50 V 78 L 94 96 H 84 Z', 'body'),
      path('cone-rib', 'M 94 32 L 110 50 M 94 96 L 110 78', 'none', 'muted'),
      path('cake-spout', 'M 110 62 H 120 V 68 H 110 Z', 'body', 'accent'),
      path('shaft', 'M 30 64 H 106', 'none', 'muted', 4),
      // 螺旋叶片：斜置短桨沿轴推料（竖直密条会被读成栅栏）。
      path('flights', 'M 36 46 L 46 82 M 50 42 L 60 86 M 64 42 L 74 86 M 78 44 L 88 84', 'none', 'accent', 4),
      path('filtrate', 'M 56 96 V 106', 'none', 'accent', 4),
      path('filtrate-tray', 'M 42 106 H 70 V 114 H 42 Z', 'accentDim', 'accent'),
      path('legs', 'M 34 96 V 108 M 76 96 V 108', 'none', 'outline'),
      path('base', 'M 28 110 H 92', 'none', 'muted')
    ],
    [
      port('in', 44, 20, { medium: 'sludge', direction: 'in' }),
      port('out', 120, 64, { medium: 'sludge', direction: 'out' }),
      port('filtrate', 56, 120, { medium: 'process', direction: 'out' })
    ]
  ),
  // 活塞式空压机：卧式气缸 + 活塞与活塞杆 + 飞轮曲柄，进出气在缸盖顶部。
  // 与回转式压缩机（三角机壳 + 转子）靠「直筒气缸 + 外露活塞杆 + 飞轮」区分。
  symbol(
    'piston-compressor',
    'machines',
    [
      // 气缸本体 + 缸盖（左侧厚法兰板）：活塞在缸内往复，活塞杆从缸盖穿出接到飞轮曲柄。
      path('cylinder', 'M 36 34 H 84 V 90 H 36 Z', 'body'),
      path('head', 'M 26 28 H 36 V 96 H 26 Z', 'muted', 'outline'),
      path('piston', 'M 62 38 H 70 V 86 H 62 Z', 'accentDim', 'accent'),
      path('piston-rings', 'M 62 46 H 70 M 62 78 H 70', 'none', 'body'),
      path('rod', 'M 36 62 H 62', 'none', 'muted', 4),
      path('crank-case', 'M 84 46 H 94 V 78 H 84 Z', 'body'),
      // 飞轮是一整只带辐条与轮毂的盘：内圈用空心，实心填充会读成「扇形」。
      path('flywheel', 'M 118 62 A 16 16 0 1 1 86 62 A 16 16 0 1 1 118 62 Z', 'accentDim', 'accent'),
      path('flywheel-spokes', 'M 102 46 V 78 M 86 62 H 118', 'none', 'accent', 2),
      path('flywheel-hub', 'M 108 62 A 6 6 0 1 1 96 62 A 6 6 0 1 1 108 62 Z', 'body', 'body'),
      path('crank', 'M 102 62 L 96 76', 'none', 'muted', 3),
      path('legs', 'M 36 90 V 104 M 84 90 V 104', 'none', 'outline'),
      path('base', 'M 28 106 H 106', 'none', 'muted'),
      path('valve-in', 'M 46 34 V 18', 'none', 'outline', 4),
      path('valve-out', 'M 74 34 V 18', 'none', 'outline', 4),
      path('valve-caps', 'M 38 18 H 54 M 66 18 H 82', 'none', 'muted', 3)
    ],
    [
      port('in', 46, 20, { medium: 'air', direction: 'in' }),
      port('out', 76, 20, { medium: 'air', direction: 'out' })
    ]
  ),
  // 三通阀：T 形阀体（一进两出），阀杆与手柄在阀体上方，支路垂直向下。
  // 与正三通管件（没有阀杆与手柄）靠「阀杆 + 手柄」区分。
  symbol(
    'three-way-valve',
    'valves',
    [
      path('pipe-a', 'M 8 58 H 34', 'none', 'outline', 4),
      path('pipe-b', 'M 94 58 H 120', 'none', 'outline', 4),
      path('pipe-c', 'M 64 82 V 120', 'none', 'outline', 4),
      path('body', 'M 34 44 H 94 V 72 H 34 Z', 'body'),
      path('body-leg', 'M 52 72 V 82 H 76 V 72', 'body'),
      path('bore', 'M 40 58 H 88 M 64 58 V 80', 'none', 'accent', 4),
      path('stem', 'M 64 44 V 30', 'none', 'outline', 3),
      path('handle', 'M 44 22 H 84 V 30 H 44 Z', 'accentDim', 'accent')
    ],
    [
      port('in', 8, 58, { medium: 'process', direction: 'both' }),
      port('out', 120, 58, { medium: 'process', direction: 'both' }),
      port('branch', 64, 120, { medium: 'process', direction: 'both' })
    ]
  ),
  // 排泥阀：角式阀体（进水平、出向下）+ 顶部活塞执行器，用于沉淀池 / 池底排泥管。
  // 与角阀（手轮在弯头外侧）靠「顶部方形活塞缸 + 竖直向下的出口」区分。
  symbol(
    'mud-valve',
    'valves',
    [
      path('pipe-in', 'M 8 52 H 42', 'none', 'outline', 4),
      // 角式阀体画成上宽下窄的梯形：排泥阀的阀腔本身就是从水平进口向下方出口收口，
      // 画成方箱会与三通阀的 T 形阀体在小尺寸下撞形。
      path('body', 'M 42 32 H 86 L 76 84 H 52 Z', 'body'),
      path('seat', 'M 54 74 H 74', 'none', 'accent', 4),
      path('pipe-out', 'M 64 84 V 120', 'none', 'outline', 6),
      // 双作用气缸：缸体上方两只气口接侧向气源管，是气动排泥阀的执行机构特征。
      path('cylinder', 'M 46 12 H 82 V 32 H 46 Z', 'accentDim', 'accent'),
      path('air-a', 'M 46 18 H 34 V 26', 'none', 'accent', 2),
      path('air-b', 'M 82 18 H 94 V 26', 'none', 'accent', 2),
      path('piston', 'M 52 20 H 76 V 26 H 52 Z', 'body', 'none'),
      path('rod', 'M 64 32 V 48', 'none', 'accent', 3),
      path('disc', 'M 52 48 H 76 V 58 H 52 Z', 'accentDim', 'accent'),
      path('ribs', 'M 48 60 L 56 74 M 80 60 L 72 74', 'none', 'muted')
    ],
    [
      port('in', 8, 52, { medium: 'sludge', direction: 'in' }),
      port('out', 64, 120, { medium: 'sludge', direction: 'out' })
    ]
  ),
  // 背压阀：阀体上方是一只装弹簧的圆顶罩 + 调节螺母，弹簧压住阀瓣维持上游压力。
  // 与减压阀（平顶阀盖 + 调节螺杆）靠「圆顶罩里的螺旋弹簧」区分。
  symbol(
    'back-pressure-valve',
    'valves',
    [
      path('pipe', 'M 8 78 H 30 M 98 78 H 120', 'none', 'outline', 4),
      path('body', 'M 30 56 L 98 100 V 56 L 30 100 Z', 'body'),
      // 弹簧罩是半圆拱（桁架三角会被读成帐篷），罩内竖放一圈压缩弹簧。
      path('dome', 'M 44 58 A 20 20 0 0 1 84 58 Z', 'none', 'accent'),
      path('spring', 'M 56 54 H 72 M 56 48 H 72 M 56 42 H 72 M 56 36 H 72 M 56 30 H 72', 'none', 'accent', 3),
      path('spring-ends', 'M 56 54 V 30 M 72 54 V 30', 'none', 'accent', 2),
      path('adjust', 'M 64 30 V 18', 'none', 'outline', 3),
      path('nut', 'M 54 12 H 74 V 18 H 54 Z', 'accentDim', 'accent'),
      path('arrow', 'M 36 116 H 92 M 84 110 L 92 116 L 84 122', 'none', 'muted')
    ],
    [
      port('in', 8, 78, { medium: 'chemical', direction: 'both' }),
      port('out', 120, 78, { medium: 'chemical', direction: 'both' })
    ]
  ),
  // 真空破坏阀：装在管顶，阀体上是一圈滤网罩，管内出现负压时从大气吸入空气破真空。
  // 与排气阀（浮球 + 排气小帽）靠「大直径滤网罩 + 双向进气弧线」区分。
  symbol(
    'vacuum-breaker',
    'valves',
    [
      path('pipe-outer', 'M 8 100 H 120', 'none', 'outline', 14),
      path('pipe-inner', 'M 8 100 H 120', 'none', 'body', 8),
      path('riser-outer', 'M 64 100 V 62', 'none', 'outline', 14),
      path('riser-inner', 'M 64 100 V 62', 'none', 'body', 8),
      path('body', 'M 48 46 H 80 V 62 H 48 Z', 'body'),
      // 罩体是环形进气格栅（横向百叶），不是一排竖齿 —— 竖齿会被读成梳子。
      path('screen', 'M 40 34 H 88 V 46 H 40 Z', 'accentDim', 'accent'),
      path('screen-mesh', 'M 44 37 H 84 M 44 40 H 84 M 44 43 H 84', 'none', 'body', 2),
      path('cowl', 'M 34 34 Q 64 16 94 34', 'none', 'accent'),
      path('air-in', 'M 40 22 Q 32 14 38 6 M 88 22 Q 96 14 90 6', 'none', 'accent')
    ],
    [
      port('in', 8, 100, { medium: 'process', direction: 'both' }),
      port('out', 120, 100, { medium: 'process', direction: 'both' }),
      port('air', 64, 8, { medium: 'air', direction: 'in' })
    ]
  ),
  // 锥底罐：圆柱筒 + 60° 锥底 + 支腿，锥尖排空，污泥 / 浓浆常用。
  // 与污泥料斗（只有锥斗与顶部格栅、没有直筒段）靠「直筒 + 锥底」区分。
  symbol(
    'cone-bottom-tank',
    'vessels',
    [
      path('shell', 'M 30 20 H 98 V 74 H 30 Z', 'body'),
      path('cone', 'M 30 74 H 98 L 70 108 H 58 Z', 'body'),
      path('liquid', 'M 34 44 H 94 V 74 H 34 Z', 'accentDim', 'none'),
      path('surface', 'M 34 44 H 94', 'none', 'accent', 3),
      path('hatch', 'M 82 32 A 5 5 0 1 1 72 32 A 5 5 0 1 1 82 32 Z', 'none', 'muted'),
      path('legs', 'M 44 98 V 116 M 84 98 V 116', 'none', 'outline'),
      path('base', 'M 38 118 H 90', 'none', 'muted'),
      path('inlet', 'M 8 40 H 30', 'none', 'outline', 4),
      path('outlet', 'M 64 108 V 120', 'none', 'outline', 4),
      path('level', 'M 86 54 H 92 M 86 62 H 92 M 86 70 H 92', 'none', 'accent')
    ],
    [
      port('in', 8, 40, { medium: 'process', direction: 'in' }),
      port('out', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  // 气液分离器：立式筒体 + 顶部除雾器（人字形折板）+ 切向进气 + 顶部出气 + 底部排液。
  // 与立式罐（有液位与液体填充）靠「无液位填充 + 除雾折板」区分。
  symbol(
    'gas-liquid-separator',
    'vessels',
    [
      path('shell', 'M 34 26 H 94 V 100 Q 94 116 64 116 Q 34 116 34 100 Z', 'body'),
      path('top-flat', 'M 28 26 H 100', 'none', 'outline', 4),
      // 除雾器：横贯筒体的人字形折板组，气体必须折返才能穿过去。
      path('demister', 'M 38 44 L 48 54 L 58 44 L 68 54 L 78 44 L 88 54 L 94 44', 'none', 'accent', 3),
      path('demister-frame', 'M 34 40 H 94 M 34 58 H 94', 'none', 'muted'),
      // 切向进气：进气管以斜角插进筒壁，是旋流分离的判据。
      path('inlet', 'M 8 74 L 34 66', 'none', 'outline', 7),
      path('gas-out', 'M 64 14 V 8', 'none', 'outline', 4),
      path('liquid-out', 'M 64 114 V 120', 'none', 'outline', 4),
      path('level', 'M 80 88 H 88 M 80 96 H 88', 'none', 'accent')
    ],
    [
      port('in', 8, 66, { medium: 'process', direction: 'in' }),
      port('gas', 64, 8, { medium: 'air', direction: 'out' }),
      port('liquid', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['pressure', 'level', 'alarm']
  ),
  // 水锤消除罐（调压塔）：高瘦立罐 + 顶部压缩空气接管 + 罐内水位 + 底部接主管。
  // 与立式罐（矮胖、横向进出）靠「高径比 + 顶部气腔 + 底部单口」区分。
  symbol(
    'surge-tank',
    'vessels',
    [
      path('shell', 'M 46 24 H 82 V 104 H 46 Z', 'body'),
      path('dome', 'M 46 24 Q 64 8 82 24', 'body'),
      path('water', 'M 50 70 H 78 V 100 H 50 Z', 'accentDim', 'none'),
      path('surface', 'M 50 70 H 78', 'none', 'accent', 3),
      path('bands', 'M 46 40 H 82 M 46 58 H 82', 'none', 'muted'),
      path('air', 'M 64 16 V 8', 'none', 'outline', 3),
      path('base', 'M 40 104 H 88 V 112 H 40 Z', 'body'),
      path('pipe-outer', 'M 64 112 V 120', 'none', 'outline', 12),
      path('pipe-inner', 'M 64 112 V 120', 'none', 'body', 6)
    ],
    [
      port('air', 64, 8, { medium: 'air', direction: 'in' }),
      port('in', 64, 120, { medium: 'process', direction: 'both' })
    ],
    ['level', 'pressure', 'alarm']
  ),
  // 钠离子交换软化器：立式罐 + 树脂层（细点）+ 顶部多路阀 + 旁侧盐箱与盐液管。
  // 与活性炭柱（斜线滤料、无盐箱）和砂滤池（矩形池体）靠「树脂点层 + 盐箱」区分。
  symbol(
    'softener',
    'treatment',
    [
      path('shell', 'M 38 26 H 90 V 98 C 90 110 38 110 38 98 Z', 'body'),
      path('distributor', 'M 42 38 H 86', 'none', 'accent', 3),
      path('resin', 'M 46 64 A 3 3 0 1 1 40 64 A 3 3 0 1 1 46 64 Z M 56 64 A 3 3 0 1 1 50 64 A 3 3 0 1 1 56 64 Z M 66 64 A 3 3 0 1 1 60 64 A 3 3 0 1 1 66 64 Z M 76 64 A 3 3 0 1 1 70 64 A 3 3 0 1 1 76 64 Z M 86 64 A 3 3 0 1 1 80 64 A 3 3 0 1 1 86 64 Z M 51 74 A 3 3 0 1 1 45 74 A 3 3 0 1 1 51 74 Z M 61 74 A 3 3 0 1 1 55 74 A 3 3 0 1 1 61 74 Z M 71 74 A 3 3 0 1 1 65 74 A 3 3 0 1 1 71 74 Z M 81 74 A 3 3 0 1 1 75 74 A 3 3 0 1 1 81 74 Z M 56 84 A 3 3 0 1 1 50 84 A 3 3 0 1 1 56 84 Z M 66 84 A 3 3 0 1 1 60 84 A 3 3 0 1 1 66 84 Z M 76 84 A 3 3 0 1 1 70 84 A 3 3 0 1 1 76 84 Z', 'none', 'accent'),
      path('resin-top', 'M 42 60 H 86', 'none', 'outline'),
      path('resin-bottom', 'M 42 90 H 86', 'none', 'outline'),
      path('valve', 'M 50 10 H 78 V 26 H 50 Z', 'accentDim', 'accent'),
      path('valve-knob', 'M 64 10 V 4', 'none', 'accent', 3),
      path('inlet', 'M 8 44 H 38', 'none', 'outline', 4),
      path('outlet', 'M 90 44 H 118', 'none', 'outline', 4),
      path('brine-tank', 'M 96 66 H 120 V 104 H 96 Z', 'body'),
      path('brine', 'M 99 84 H 117 V 101 H 99 Z', 'accentDim', 'none'),
      path('brine-line', 'M 90 72 H 96', 'none', 'accent', 3)
    ],
    [
      port('in', 8, 44, { medium: 'process', direction: 'in' }),
      port('out', 120, 44, { medium: 'process', direction: 'out' }),
      port('brine', 120, 84, { medium: 'chemical', direction: 'in' })
    ],
    ['running', 'alarm']
  ),
  // 多介质过滤器：立式罐 + 三层不同粒度滤料（无烟煤 / 石英砂 / 砾石）+ 顶部多路阀 + 人孔。
  // 与砂滤池（矩形池体 + 两层颗粒）和活性炭柱（斜线滤料）靠「三层分级滤料」区分。
  symbol(
    'multimedia-filter',
    'treatment',
    [
      path('shell', 'M 40 26 H 88 V 100 H 40 Z', 'body'),
      path('dome', 'M 40 26 Q 64 12 88 26', 'body'),
      path('anthracite', 'M 46 46 H 82', 'none', 'accent', 3),
      path('anthracite-grain', 'M 50 50 L 54 56 M 60 50 L 64 56 M 70 50 L 74 56 M 80 50 L 84 56', 'none', 'accent'),
      path('sand', 'M 46 62 H 82', 'none', 'outline'),
      path('sand-grain', 'M 50 68 A 2.5 2.5 0 1 1 45 68 A 2.5 2.5 0 1 1 50 68 Z M 58 68 A 2.5 2.5 0 1 1 53 68 A 2.5 2.5 0 1 1 58 68 Z M 66 68 A 2.5 2.5 0 1 1 61 68 A 2.5 2.5 0 1 1 66 68 Z M 74 68 A 2.5 2.5 0 1 1 69 68 A 2.5 2.5 0 1 1 74 68 Z M 82 68 A 2.5 2.5 0 1 1 77 68 A 2.5 2.5 0 1 1 82 68 Z M 54 74 A 2.5 2.5 0 1 1 49 74 A 2.5 2.5 0 1 1 54 74 Z M 62 74 A 2.5 2.5 0 1 1 57 74 A 2.5 2.5 0 1 1 62 74 Z M 70 74 A 2.5 2.5 0 1 1 65 74 A 2.5 2.5 0 1 1 70 74 Z M 78 74 A 2.5 2.5 0 1 1 73 74 A 2.5 2.5 0 1 1 78 74 Z', 'none', 'accent'),
      path('gravel', 'M 46 80 H 82', 'none', 'outline'),
      path('gravel-grain', 'M 53 87 A 4 4 0 1 1 45 87 A 4 4 0 1 1 53 87 Z M 65 87 A 4 4 0 1 1 57 87 A 4 4 0 1 1 65 87 Z M 77 87 A 4 4 0 1 1 69 87 A 4 4 0 1 1 77 87 Z', 'none', 'muted'),
      path('valve', 'M 50 6 H 78 V 18 H 50 Z', 'accentDim', 'accent'),
      path('manhole', 'M 82 34 A 5 5 0 1 1 72 34 A 5 5 0 1 1 82 34 Z', 'none', 'muted'),
      path('inlet', 'M 8 36 H 40', 'none', 'outline', 4),
      path('outlet', 'M 88 92 H 120', 'none', 'outline', 4),
      path('backwash', 'M 64 100 V 120', 'none', 'outline', 4)
    ],
    [
      port('in', 8, 36, { medium: 'process', direction: 'in' }),
      port('out', 120, 92, { medium: 'process', direction: 'out' }),
      port('backwash', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['pressure', 'alarm']
  ),
  // 保安（精密）过滤器：细长筒体 + 顶盖 + 内部滤芯束 + 底部集水腔，侧挂差压表。
  // 与多介质过滤器（颗粒滤料分层）和压力罐（P 字样 + 加强带）靠「一排竖直滤芯」区分。
  symbol(
    'cartridge-filter',
    'treatment',
    [
      path('shell', 'M 46 30 H 82 V 104 H 46 Z', 'body'),
      path('dome', 'M 46 30 Q 64 18 82 30', 'body'),
      path('head', 'M 40 104 H 88 V 112 H 40 Z', 'accentDim', 'accent'),
      path('plate-top', 'M 50 46 H 78', 'none', 'muted', 3),
      path('plate-bottom', 'M 50 96 H 78', 'none', 'muted', 3),
      path('cartridges', 'M 55 46 V 96 M 61 46 V 96 M 67 46 V 96 M 73 46 V 96', 'none', 'accent'),
      path('gauge', 'M 96 34 A 6 6 0 1 1 84 34 A 6 6 0 1 1 96 34 Z', 'body', 'accent'),
      path('gauge-stem', 'M 84 34 H 82', 'none', 'accent', 2),
      path('inlet', 'M 8 64 H 46', 'none', 'outline', 4),
      path('outlet', 'M 82 64 H 120', 'none', 'outline', 4),
      path('drain', 'M 64 112 V 120', 'none', 'outline', 4)
    ],
    [
      port('in', 8, 64, { medium: 'process', direction: 'in' }),
      port('out', 120, 64, { medium: 'process', direction: 'out' }),
      port('drain', 64, 120, { medium: 'process', direction: 'out' })
    ],
    ['pressure', 'alarm']
  ),
  // 臭氧发生器：机柜 + 两根平行放电管 + 电源模块与指示灯，气源进、臭氧出。
  // 与加药撬（罐 + 泵 + 管路）靠「放电管组 + 电控柜」区分。
  symbol(
    'ozone-generator',
    'treatment',
    [
      path('cabinet', 'M 22 28 H 106 V 104 H 22 Z', 'body'),
      path('tube-a', 'M 34 48 H 94', 'none', 'accent', 4),
      path('tube-b', 'M 34 62 H 94', 'none', 'accent', 4),
      path('tube-caps', 'M 34 42 V 68 M 94 42 V 68', 'none', 'muted', 3),
      path('psu', 'M 34 76 H 66 V 94 H 34 Z', 'accentDim', 'accent'),
      path('lamp-a', 'M 78 82 A 4 4 0 1 1 70 82 A 4 4 0 1 1 78 82 Z', 'accent', 'accent'),
      path('lamp-b', 'M 90 82 A 4 4 0 1 1 82 82 A 4 4 0 1 1 90 82 Z', 'accentDim', 'accent'),
      path('feet', 'M 30 104 V 112 M 98 104 V 112 M 24 114 H 104', 'none', 'outline'),
      path('air-in', 'M 8 54 H 22', 'none', 'outline', 4),
      path('ozone-out', 'M 106 54 H 120', 'none', 'outline', 4)
    ],
    [
      port('in', 8, 54, { medium: 'air', direction: 'in' }),
      port('out', 120, 54, { medium: 'ozone', direction: 'out' })
    ],
    ['running', 'alarm']
  ),
  // 斜管（斜板）沉淀池：池体 + 一组倾斜平行板 + 顶部集水槽 + 底部集泥斗。
  // 与平流沉淀池 / 沉砂池（无斜板束）靠「倾斜平行板组」区分。
  symbol(
    'lamella-clarifier',
    'treatment',
    [
      path('shell', 'M 16 32 H 112 V 92 H 16 Z', 'body'),
      path('rim', 'M 10 32 H 118', 'none', 'outline', 3),
      path('water', 'M 20 42 H 108 V 88 H 20 Z', 'accentDim', 'none'),
      path('plates', 'M 42 44 L 58 86 M 54 44 L 70 86 M 66 44 L 82 86 M 78 44 L 94 86', 'none', 'accent'),
      path('plate-frame-top', 'M 36 42 H 98', 'none', 'muted'),
      path('plate-frame-bottom', 'M 36 88 H 100', 'none', 'muted'),
      path('trough', 'M 100 42 H 108 V 54 H 100 Z', 'body', 'muted'),
      path('hopper', 'M 40 92 H 88 L 74 110 H 54 Z', 'body'),
      path('sludge', 'M 58 102 H 70', 'none', 'warm', 3),
      path('inlet', 'M 8 64 H 16', 'none', 'outline', 4),
      path('outlet', 'M 112 48 H 120', 'none', 'outline', 4)
    ],
    [
      port('in', 8, 64, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 48, { medium: 'process', direction: 'out' }),
      port('sludge', 64, 112, { medium: 'sludge', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  // 人工湿地：床体 + 水面 + 挺水植物（茎与叶），进水从一端、出水从另一端。
  // 与氧化塘 / 各类池体靠「水面上的植物」区分，这是它唯一的判据。
  symbol(
    'wetland',
    'treatment',
    [
      path('bed', 'M 14 56 H 114 V 92 H 14 Z', 'body'),
      path('water', 'M 18 62 H 110 V 88 H 18 Z', 'accentDim', 'none'),
      path('surface', 'M 14 56 H 114', 'none', 'accent', 3),
      path('plant-a', 'M 34 56 V 30 M 34 38 L 27 31 M 34 46 L 41 39', 'none', 'accent'),
      path('plant-b', 'M 50 56 V 22 M 50 32 L 43 24 M 50 42 L 57 34', 'none', 'accent'),
      path('plant-c', 'M 66 56 V 32 M 66 40 L 59 33 M 66 48 L 73 41', 'none', 'accent'),
      path('plant-d', 'M 82 56 V 24 M 82 34 L 75 26 M 82 44 L 89 36', 'none', 'accent'),
      path('plant-e', 'M 98 56 V 34 M 98 42 L 91 35', 'none', 'accent'),
      path('inlet', 'M 8 74 H 14', 'none', 'outline', 4),
      path('outlet', 'M 114 74 H 120', 'none', 'outline', 4)
    ],
    [
      port('in', 8, 74, { medium: 'sewage', direction: 'in' }),
      port('out', 120, 74, { medium: 'process', direction: 'out' })
    ],
    ['level', 'alarm']
  ),
  // 雷达液位计：表头 + 平面天线 + 两道笔直的发射波束 + 液面，靠「直束」与超声波的「弧线声波」区分。
  symbol(
    'radar-level',
    'instruments',
    [
      // 罐体轮廓：雷达装在罐顶法兰上，波束打进罐内打到液面 —— 没有罐体时整台仪表会被读成台灯。
      path('tank', 'M 20 40 H 108 V 118 H 20 Z', 'none', 'outline', 3),
      path('tank-rim', 'M 14 40 H 114', 'none', 'outline', 4),
      path('liquid', 'M 24 86 H 104 V 114 H 24 Z', 'accentDim', 'none'),
      path('surface', 'M 24 86 H 104', 'none', 'accent', 3),
      path('body', 'M 44 12 H 84 V 30 H 44 Z', 'body'),
      path('flange', 'M 38 30 H 90 V 34 H 38 Z', 'accentDim', 'accent'),
      // 雷达是窄波束测距：两道几乎平行的竖直束线，打到液面后反射回来；无线宽张角的弧线。
      path('beam', 'M 52 34 V 84 M 76 34 V 84', 'none', 'accent'),
      path('echo', 'M 52 84 L 64 90 L 76 84', 'none', 'warm'),
      path('ticks', 'M 96 56 H 104 M 96 66 H 104 M 96 76 H 104', 'none', 'muted')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 磁翻板液位计：竖直测量管 + 管外一排翻转磁柱（液位以下换色）+ 上下法兰接管。
  // 与玻璃板液位计（管内充满液体 + 刻度线）靠「管外小方块翻板」区分。
  symbol(
    'magnetic-level-gauge',
    'instruments',
    [
      path('tube', 'M 58 16 H 68 V 112 H 58 Z', 'body'),
      path('flags-hot', 'M 74 26 H 86 V 32 H 74 Z M 74 36 H 86 V 42 H 74 Z M 74 46 H 86 V 52 H 74 Z M 74 56 H 86 V 62 H 74 Z M 74 66 H 86 V 72 H 74 Z', 'accent', 'accent'),
      path('flags-cold', 'M 74 76 H 86 V 82 H 74 Z M 74 86 H 86 V 92 H 74 Z M 74 96 H 86 V 102 H 74 Z', 'muted', 'muted'),
      path('flange-top', 'M 50 12 H 76', 'none', 'outline', 4),
      path('flange-bottom', 'M 50 116 H 76', 'none', 'outline', 4),
      path('stub-top', 'M 64 12 V 8', 'none', 'outline', 3),
      path('stub-bottom', 'M 64 116 V 120', 'none', 'outline', 3)
    ],
    [
      port('top', 64, 8, { direction: 'both' }),
      port('bottom', 64, 120, { direction: 'both' })
    ],
    ['value', 'alarm']
  ),
  // 差压变送器：方形表头 + 显示屏 + 高 / 低压两根引压管与法兰，用于过滤器与流量元件的差压。
  // 与压力表（圆形表盘 + 指针 + P 字样）靠「两只引压口 + 方表头」区分。
  symbol(
    'dp-transmitter',
    'instruments',
    [
      path('body', 'M 34 30 H 94 V 72 H 34 Z', 'body'),
      path('display', 'M 42 38 H 86 V 58 H 42 Z', 'accentDim', 'none'),
      path('reading', 'M 46 52 L 54 46 L 62 52 L 70 44 L 78 50 L 82 46', 'none', 'accent'),
      path('cable', 'M 64 30 V 16', 'none', 'muted', 3),
      path('hp', 'M 44 72 V 96', 'none', 'outline', 3),
      path('lp', 'M 84 72 V 96', 'none', 'outline', 3),
      path('flange-hp', 'M 36 96 H 52 V 102 H 36 Z', 'accentDim', 'accent'),
      path('flange-lp', 'M 76 96 H 92 V 102 H 76 Z', 'accentDim', 'accent'),
      path('manifold', 'M 44 84 H 84', 'none', 'muted')
    ],
    [
      port('high', 44, 120, { direction: 'both' }),
      port('low', 84, 120, { direction: 'both' })
    ],
    ['value', 'alarm']
  ),
  // 转子流量计：竖直锥形玻璃管 + 管内浮子 + 右侧刻度，下进上出。
  // 与电磁 / 涡街流量计（水平管段 + 表头）靠「竖直锥管 + 浮子」区分。
  symbol(
    'rotameter',
    'instruments',
    [
      // 锥管必须「上宽下窄」：浮子被上升气流 / 液流托高时环隙变大，读数才随流量增大。
      // 画成上窄下宽会把刻度方向整个读反。
      path('tube', 'M 46 26 H 82 L 76 100 H 52 Z', 'none', 'outline'),
      path('float', 'M 72 66 A 8 4 0 1 1 56 66 A 8 4 0 1 1 72 66 Z', 'accentDim', 'accent'),
      path('float-stem', 'M 64 62 V 70', 'none', 'accent'),
      // 刻度上疏下密：靠上是大流量区，与锥管张开的趋势一致。
      path('scale', 'M 86 30 H 98 M 86 42 H 94 M 86 54 H 98 M 86 68 H 94 M 86 82 H 98', 'none', 'muted'),
      path('stub-top', 'M 64 26 V 12', 'none', 'outline', 4),
      path('stub-bottom', 'M 64 100 V 116', 'none', 'outline', 4),
      path('flange-top', 'M 52 12 H 76', 'none', 'muted', 3),
      path('flange-bottom', 'M 50 116 H 78', 'none', 'muted', 3)
    ],
    [
      // 下进上出：介质从底部进入、托起浮子后从顶部流出。
      port('in', 64, 120, { medium: 'process', direction: 'in' }),
      port('out', 64, 8, { medium: 'process', direction: 'out' })
    ],
    ['value', 'alarm']
  ),
  // 污泥含水率仪：圆表头 + H2O 字样 + 下方称量盘与烘干灯（暖色），用于脱水后泥饼。
  // 与总磷仪（消解块 + 两只试剂瓶）靠「称量盘 + 烘干灯」区分。
  symbol(
    'sludge-moisture-meter',
    'instruments',
    [
      path('body', 'M 104 56 A 38 38 0 1 1 28 56 A 38 38 0 1 1 104 56 Z', 'body'),
      path('ring', 'M 96 56 A 30 30 0 1 1 36 56 A 30 30 0 1 1 96 56 Z', 'none', 'muted'),
      text('name', 'H2O', 64, 63),
      path('pan', 'M 42 96 H 86 L 78 108 H 50 Z', 'accentDim', 'accent'),
      path('sample', 'M 48 100 H 80 V 104 H 48 Z', 'warm', 'none'),
      path('lamp', 'M 92 94 H 106 V 106 H 92 Z', 'warm', 'warm'),
      path('lamp-rays', 'M 90 100 H 84 M 86 94 L 82 90', 'none', 'warm'),
      path('cable', 'M 64 18 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 甲烷（可燃气体）探测器：圆表头 + CH4 字样 + 下方扩散式格栅进气头。
  // 与硫化氢探测器（同形表头）靠字样区分；两者都是「圆表头 + 格栅」的统一形制。
  symbol(
    'methane-detector',
    'instruments',
    [
      path('body', 'M 104 58 A 40 40 0 1 1 24 58 A 40 40 0 1 1 104 58 Z', 'body'),
      path('ring', 'M 96 58 A 32 32 0 1 1 32 58 A 32 32 0 1 1 96 58 Z', 'none', 'muted'),
      text('name', 'CH4', 64, 65),
      path('grille', 'M 46 96 H 82 V 108 H 46 Z', 'accentDim', 'accent'),
      path('grille-slots', 'M 52 96 V 108 M 58 96 V 108 M 64 96 V 108 M 70 96 V 108 M 76 96 V 108', 'none', 'body'),
      path('stem', 'M 64 108 V 116', 'none', 'accent', 3),
      path('cable', 'M 64 18 V 8', 'none', 'accent')
    ],
    [port('tap', 64, 120, { direction: 'both' })],
    ['value', 'alarm']
  ),
  // 排空口（放空）：主管上的向下支管 + 阀门 + 敞口散排，箭头标出排放方向。
  // 与取样口（支管末端是封闭取样杯）靠「敞口漏斗 + 散排水花」区分。
  symbol(
    'pipe-drain',
    'pipes',
    [
      path('main', 'M 8 40 H 120 V 60 H 8 Z', 'body'),
      path('branch', 'M 56 60 V 74', 'none', 'outline', 8),
      path('valve', 'M 46 74 H 66 V 88 H 46 Z', 'body'),
      path('handle', 'M 46 66 H 66', 'none', 'accent', 3),
      path('funnel', 'M 40 92 H 72 L 66 104 H 46 Z', 'none', 'muted'),
      path('splash', 'M 32 110 H 80', 'none', 'accent', 3),
      path('drops', 'M 46 106 L 44 110 M 56 106 V 111 M 66 106 L 68 110', 'none', 'accent'),
      path('arrow', 'M 56 116 V 122 M 52 118 L 56 122 L 60 118', 'none', 'accent')
    ],
    [
      port('in', 8, 50, { medium: 'process', direction: 'both' }),
      port('out', 120, 50, { medium: 'process', direction: 'both' })
    ]
  ),
  // 通气管（通气帽）：主管上接出的向上立管 + 伞形通气帽 + 两侧出气，用于池体与水箱呼吸。
  // 与真空破坏阀（阀体 + 滤网罩 + 双向破真空）靠「伞形帽 + 竖管」区分。
  symbol(
    'pipe-vent',
    'pipes',
    [
      path('main', 'M 8 88 H 120 V 108 H 8 Z', 'body'),
      // 鹅颈回弯：立管到顶后转 180° 折回、开口朝下，雨水与杂物不会直接落进管内。
      // 原来是「立管 + 伞帽 + 双向出气弧」，缩略图尺寸下与真空破坏阀几乎一样，
      // 那个形制已归真空破坏阀，通气管改用排水标准里更明确的鹅颈帽。
      path('riser-outer', 'M 48 88 V 40', 'none', 'outline', 14),
      path('riser-inner', 'M 48 88 V 40', 'none', 'body', 8),
      path('bend-outer', 'M 48 40 A 22 22 0 0 1 92 40', 'none', 'outline', 14),
      path('bend-inner', 'M 48 40 A 22 22 0 0 1 92 40', 'none', 'body', 8),
      path('down-outer', 'M 92 40 V 56', 'none', 'outline', 14),
      path('down-inner', 'M 92 40 V 56', 'none', 'body', 8),
      path('mouth', 'M 84 56 H 100 V 62 H 84 Z', 'body'),
      path('mouth-lip', 'M 82 62 H 102', 'none', 'muted', 3),
      path('air-a', 'M 88 68 Q 86 74 88 80', 'none', 'accent'),
      path('air-b', 'M 96 68 Q 98 74 96 80', 'none', 'accent')
    ],
    [
      port('in', 8, 98, { medium: 'process', direction: 'both' }),
      port('out', 120, 98, { medium: 'process', direction: 'both' }),
      port('vent', 92, 84, { medium: 'air', direction: 'out' })
    ]
  ),
  // 管道支吊架：管段 + 下方槽钢横担 + 立柱 + 底板 + 加劲肋，用于出支吊架图。
  // 与所有管件区分：它不改变流向，是承重构件，管段上方没有阀门或接管。
  symbol(
    'pipe-support',
    'pipes',
    [
      path('pipe', 'M 8 38 H 120 V 62 H 8 Z', 'body'),
      path('flow', 'M 16 50 H 68 M 60 44 L 68 50 L 60 56', 'none', 'accent'),
      path('saddle', 'M 38 62 H 90 V 72 H 38 Z', 'body'),
      path('post', 'M 58 72 H 70 V 112 H 58 Z', 'body'),
      path('base', 'M 42 112 H 86 V 120 H 42 Z', 'muted', 'outline'),
      path('gusset-a', 'M 38 72 L 52 86', 'none', 'muted'),
      path('gusset-b', 'M 90 72 L 76 86', 'none', 'muted')
    ],
    [
      port('in', 8, 50, { medium: 'process', direction: 'both' }),
      port('out', 120, 50, { medium: 'process', direction: 'both' })
    ]
  ),
  // 穿墙套管：两道墙体（带斜纹）+ 穿过墙体的管段 + 两侧套管环，表示管道穿越池壁 / 构筑物。
  // 与盲板（管端夹盘）靠「墙体块 + 贯穿全幅的管道」区分。
  symbol(
    'pipe-sleeve',
    'pipes',
    [
      path('wall-a', 'M 44 14 H 54 V 114 H 44 Z', 'muted', 'outline'),
      path('wall-b', 'M 74 14 H 84 V 114 H 74 Z', 'muted', 'outline'),
      // 剖面斜纹只画在墙体内部（左右各一组）：横跨墙间空隙会读成一根 Z 字形管。
      path('hatch', 'M 44 22 L 54 28 M 44 36 L 54 42 M 44 50 L 54 56 M 44 64 L 54 70 M 44 78 L 54 84 M 44 92 L 54 98 M 74 22 L 84 28 M 74 36 L 84 42 M 74 50 L 84 56 M 74 64 L 84 70 M 74 78 L 84 84 M 74 92 L 84 98', 'none', 'muted'),
      path('pipe', 'M 8 56 H 120 V 72 H 8 Z', 'body'),
      path('flow', 'M 16 64 H 60 M 52 58 L 60 64 L 52 70', 'none', 'accent'),
      path('sleeve-a', 'M 58 48 V 80', 'none', 'accent', 3),
      path('sleeve-b', 'M 70 48 V 80', 'none', 'accent', 3)
    ],
    [
      port('in', 8, 64, { medium: 'process', direction: 'both' }),
      port('out', 120, 64, { medium: 'process', direction: 'both' })
    ]
  ),
  // 孔板（流量测量元件）：管段之间夹一块带中心孔的孔板 + 两侧法兰 + 上方取压口。
  // 与法兰（只是两片法兰对接）靠「板中心的通孔 + 取压管」区分。
  symbol(
    'pipe-orifice',
    'pipes',
    [
      path('pipe-a', 'M 8 52 H 46 V 76 H 8 Z', 'body'),
      path('pipe-b', 'M 82 52 H 120 V 76 H 82 Z', 'body'),
      path('flange-a', 'M 44 44 V 84', 'none', 'outline', 3),
      path('flange-b', 'M 84 44 V 84', 'none', 'outline', 3),
      path('plate', 'M 56 36 H 72 V 92 H 56 Z', 'accentDim', 'accent'),
      path('bore', 'M 60 60 H 68 V 68 H 60 Z', 'body'),
      path('tap', 'M 64 36 V 24', 'none', 'accent', 3),
      path('tap-cap', 'M 54 24 H 74', 'none', 'muted', 3)
    ],
    [
      port('in', 8, 64, { medium: 'process', direction: 'both' }),
      port('out', 120, 64, { medium: 'process', direction: 'both' })
    ]
  )

]

// 图元 → 3D 设备族：这是「图元语义」声明，不是几何换算。转换层不再按类型猜介质，
// 也不再自己维护一份 symbol→族 的表；没有对应族的图元（仪表、管段）必须由用户显式指定。
// equipmentType 只表达「默认编译成哪个族」，尺寸、标高、介质仍由图纸与用户覆盖决定。
const EQUIPMENT_TYPE_BY_SYMBOL = {
  'centrifugal-pump': 'pump',
  'gear-pump': 'pump',
  'submersible-pump': 'pump',
  'screw-pump': 'pump',
  'dosing-pump': 'pump',
  motor: 'motor',
  fan: 'blower',
  compressor: 'blower',
  'roots-blower': 'blower',
  'gate-valve': 'valve',
  'control-valve': 'valve',
  'check-valve': 'valve',
  'solenoid-valve': 'valve',
  'butterfly-valve': 'valve',
  'ball-valve': 'valve',
  'globe-valve': 'valve',
  'safety-valve': 'valve',
  'pressure-reducing-valve': 'valve',
  'foot-valve': 'valve',
  // 渠道闸门与三种带执行器的阀门：3D 阀体/法兰/阀杆通用，执行机构不单独建模（转换时逐台说明）。
  'sluice-gate': 'valve',
  'pneumatic-ball-valve': 'valve',
  'electric-gate-valve': 'valve',
  'pinch-valve': 'valve',
  'air-release-valve': 'valve',
  'vertical-tank': 'tank',
  'horizontal-tank': 'tank',
  'pressure-vessel': 'tank',
  'dosing-tank': 'tank',
  reactor: 'tank',
  // 消化池是带穹顶的立式圆罐，与 tank 族的筒体 + 上下封头一致；沼气搅拌不在 3D 侧建模。
  digester: 'tank',
  filter: 'filter',
  'heat-exchanger': 'heat-exchanger',
  'cooling-tower': 'cooling-tower',
  // 立式活性炭吸附柱：与滤池同为罐体 + 颗粒滤料层。
  'activated-carbon': 'filter',
  'rectangular-basin': 'basin',
  'aeration-basin': 'basin',
  'grit-chamber': 'basin',
  'uv-disinfection': 'basin',
  'oil-separator': 'basin',
  'equalization-basin': 'basin',
  'chlorine-contact-tank': 'basin',
  // 膜生物反应器是一体化池体（池内装膜组件），3D 侧没有膜组件族，只能按池体近似。
  'membrane-bioreactor': 'basin',
  // 格栅渠是「池体 + 栅条」，栅条本身不建模，落在滤池族；带式脱水机与刮泥机同为「机架 + 驱动」。
  // 这两条此前只在 three-bridge 的 symbolMapping 里有，catalog 缺声明会让两个入口对同一图元
  // 给出不同结果（catalog 声明优先于 symbolMapping 兜底），因此在这里补齐。
  'bar-screen': 'filter',
  'sludge-dewatering': 'scraper',
  'circular-basin': 'circular-basin',
  // 沉淀池与二沉池同族：中心进水、周边出水、底部排泥。
  clarifier: 'circular-basin',
  // 污泥浓缩池是圆池 + 锥底 + 中心导流筒：圆池族是对的，锥底与导流筒不在 3D 侧建模。
  'sludge-thickener': 'circular-basin',
  // 转鼓格栅的鼓面栅条不在 3D 侧建模，按滤池（池体 + 滤料层）近似。
  'rotary-drum-screen': 'filter',
  // 重力砂滤池：池体 + 承托层 + 石英砂层，与 filter 族的几何一一对应，无需近似。
  'sand-filter': 'filter',
  // 砂水分离器的倾斜螺旋提升槽未建模，按立式罐（下部集水箱）近似。
  'grit-separator': 'tank',
  // 配水井、厌氧池、缺氧池、SBR 池、臭氧接触池、提升泵站主体都是混凝土池体：
  // 池内件（堰墙、盖板、推进器、滗水器、布气盘、潜污泵）不在 3D 侧建模，池体 + 水面这一层是准确的。
  'distribution-well': 'basin',
  'anaerobic-tank': 'basin',
  'anoxic-tank': 'basin',
  'sbr-tank': 'basin',
  'ozone-contact-tank': 'basin',
  'lift-station': 'basin',
  // 生物处理 / 物化处理段：氧化沟是环形池、气浮池与中和池是矩形池，主体都是混凝土池体。
  // 池内件（表曝机、溶气释放器、刮渣机、加药管、pH 电极）不在 3D 侧建模，池体 + 水面这一层是准确的。
  'oxidation-ditch': 'basin',
  'air-flotation': 'basin',
  'neutralization-tank': 'basin',
  // 除臭塔是立式塔体（塔内填料层未建模），与立式罐的筒体 + 封头一致。
  'deodorization-tower': 'tank',
  // 蠕动泵是容积式软管泵：3D 侧没有单独的软管泵族，泵头 + 驱动落在 pump 族（泵头压辊不建模）。
  'peristaltic-pump': 'pump',
  // 板框压滤机与带式脱水机同属「脱水机」：3D 侧没有压滤机族，按刮泥机的机架 + 驱动近似。
  'plate-frame-press': 'scraper',
  // 斗式提升机是倾斜输送设备，与刮泥机的「机架 + 驱动」最接近（料斗与头轮不在 3D 侧建模）。
  'bucket-elevator': 'scraper',
  // 粉料仓与沼气柜都是储罐类容器：筒体 / 球壳与上下封头落在 tank 族，锥斗与导轨不建模。
  silo: 'tank',
  'gas-holder': 'tank',
  // 阀型扩充：针阀 / 旋塞阀 / 隔膜阀 / 角阀 / 刀闸阀 / 电动蝶阀 / 浮球阀在 3D 侧都是阀体 + 法兰 + 阀杆，
  // 阀针、塞体、隔膜、刀刃、执行器与浮球连杆不单独建模，转换时按阀门族并逐台说明。
  'needle-valve': 'valve',
  'plug-valve': 'valve',
  'diaphragm-valve': 'valve',
  'angle-valve': 'valve',
  'knife-gate-valve': 'valve',
  'motorized-butterfly-valve': 'valve',
  'float-valve': 'valve',
  // 加药撬是同一个底座上的「罐 + 泵 + 管路」成套装置，3D 侧没有撬块族，按立式罐表达（泵与管路不建模）。
  'chemical-dosing-skid': 'tank',
  // 污泥干化机是卧式圆筒 + 蒸汽夹套，与 tank 族的筒体 + 封头一致；内部桨叶与夹套盘管不建模。
  'sludge-dryer': 'tank',
  // 生物滤池与湿式洗涤塔的主体都是「池体 / 塔体 + 滤料层」，落在 filter 族（喷淋层与循环泵管路不建模）。
  biofilter: 'filter',
  'wet-scrubber': 'filter',
  // 反渗透撬是卧式压力膜壳：3D 侧没有膜壳族，按立式罐的筒体 + 封头近似（膜元件与集管不建模）。
  'ro-skid': 'tank',
  // 加药日用罐、污泥料斗、水封罐都是容器：料斗锥斗与格栅、水封罐的插入管不建模。
  'chemical-day-tank': 'tank',
  'sludge-hopper': 'tank',
  'water-seal-tank': 'tank',
  // 卧式离心脱水机与带式脱水机同属脱水设备，按刮泥机的机架 + 驱动近似（转鼓与螺旋不建模）；
  // 柱塞泵落在 pump 族；皮带输送机与刮泥机、螺旋输送机同为「机架 + 驱动」的输送设备。
  'sludge-centrifuge': 'scraper',
  'plunger-pump': 'pump',
  'belt-conveyor': 'scraper',
  // 第九轮扩充的机械设备：三种泵 / 压榨 / 空压机。
  // 水环真空泵与立式长轴泵都是「泵壳 + 叶轮 + 轴 + 电机」，落在 pump 族；
  // 壳底水环月牙、偏心叶轮、穿水面的长轴与喇叭口滤网不在 3D 侧建模。
  'vacuum-pump': 'pump',
  'vertical-turbine-pump': 'pump',
  // 螺旋压榨机与带式脱水机同为「机架 + 驱动」的污泥处理设备 → scraper；
  // 螺旋、滤筒与阶梯收口的锥段只留在 2D。
  'screw-press': 'scraper',
  // 活塞空压机是容积式压缩机，与鼓风机族同为「机壳 + 电机」→ blower；
  // 曲轴箱、辐条飞轮与活塞杆不建模。
  'piston-compressor': 'blower',
  // 阀型扩充：三通阀、排泥阀、背压阀、真空破坏阀在 3D 侧都是阀体 + 法兰 + 阀杆，
  // 支路、活塞缸、弹簧罩与百叶格栅不建模，转换时按阀门族逐台说明。
  'three-way-valve': 'valve',
  'mud-valve': 'valve',
  'back-pressure-valve': 'valve',
  'vacuum-breaker': 'valve',
  // 容器扩充：锥底罐、气液分离器、调压塔的主体都是筒体 + 上下封头 → tank；
  // 锥斗、除雾折板、切向进气与气腔隔板不建模。
  'cone-bottom-tank': 'tank',
  'gas-liquid-separator': 'tank',
  'surge-tank': 'tank',
  // 臭氧发生器是机柜式成套装置（柜内放电管与电源模块不建模），3D 侧没有机柜族，
  // 按立式罐表达柜体外壳。
  'ozone-generator': 'tank',
  // 软化器、多介质过滤器、保安过滤器都是「罐体 + 滤料 / 树脂层」→ filter；
  // 多路阀、盐箱、滤芯束与差压表不建模。
  softener: 'filter',
  'multimedia-filter': 'filter',
  'cartridge-filter': 'filter',
  // 斜管沉淀池与人工湿地的主体都是混凝土池体 → basin；
  // 斜板束、集水槽、集泥斗与湿生植物不建模。
  'lamella-clarifier': 'basin',
  wetland: 'basin',
  mixer: 'mixer',
  'submersible-mixer': 'mixer',
  scraper: 'scraper'
}

export const INDUSTRIAL_SYMBOLS = definitions.map((entry) =>
  EQUIPMENT_TYPE_BY_SYMBOL[entry.code]
    ? { ...entry, equipmentType: EQUIPMENT_TYPE_BY_SYMBOL[entry.code] }
    : entry
)

export const SYMBOL_CATEGORIES = [
  'machines',
  'valves',
  'vessels',
  'treatment',
  'instruments',
  'pipes'
]
export const SYMBOL_STATES = ['idle', 'running', 'alarm', 'offline']
const paletteKeys = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])
const identifier = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, minimum, maximum) =>
  typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum

const PORT_DIRECTIONS = new Set(['in', 'out', 'both'])
// 与 3D DSL 的设备族保持同一份名单；不在此列的图元不能声明默认设备族。
const EQUIPMENT_TYPES = new Set([
  'basin', 'circular-basin', 'tank', 'pump', 'blower', 'mixer', 'scraper',
  'motor', 'valve', 'filter', 'heat-exchanger', 'cooling-tower'
])
const MEDIUM_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

/**
 * 端口 = 连线锚点 + 可选的工艺语义。
 *
 * - `medium` 与 `direction` 是「图元自己知道的工艺事实」，声明了就由转换层直接采用，
 *   不允许它再按设备类型猜（猜出来的介质会否掉用户真实画出的连线）。
 * - `mechanical: true` 表示这是机械连接（电机出轴），明确不生成 3D 工艺端口。
 * - 两者都不写 = 未声明（自定义图元），转换时按设备族兜底并在报告里汇总说明。
 */
function validateSymbolPort(port, width, height) {
  if (!port || !identifier(port.id) || !finite(port.x, 0, width) || !finite(port.y, 0, height)) {
    throw new Error('图元端口无效')
  }
  const medium = port.medium === undefined ? undefined : port.medium
  if (medium !== undefined && (typeof medium !== 'string' || !MEDIUM_PATTERN.test(medium))) {
    throw new Error('图元端口介质无效')
  }
  const direction = port.direction === undefined ? undefined : port.direction
  if (direction !== undefined && !PORT_DIRECTIONS.has(direction)) {
    throw new Error('图元端口方向无效')
  }
  if (port.mechanical !== undefined && typeof port.mechanical !== 'boolean') {
    throw new Error('图元端口机械标记无效')
  }
  // 机械出轴与工艺介质互斥：既要生成工艺端口又说它是机械连接，语义自相矛盾。
  if (port.mechanical === true && (medium !== undefined || direction !== undefined)) {
    throw new Error('机械连接端口不能同时声明介质或方向')
  }
  return {
    id: port.id,
    x: port.x,
    y: port.y,
    ...(medium !== undefined ? { medium } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(port.mechanical === true ? { mechanical: true } : {})
  }
}

/** 图元声明的默认设备族；只在 3D 转换里当默认值，不参与 2D 绘制。 */
function validateEquipmentType(value) {
  if (typeof value !== 'string' || !EQUIPMENT_TYPES.has(value)) {
    throw new Error('图元设备族无效')
  }
  return value
}

/** 项目图元与内置目录共用的严格协议；只允许可序列化的路径、文本和内嵌图片部件。 */
export function validateSymbolDefinition(value) {
  if (value?.composition !== undefined) compositionJson(value)
  return validateDefinition(value, [])
}

function validateDefinition(value, ancestors) {
  if (!value || !identifier(value.code) || typeof value.category !== 'string' || !value.category.trim() || value.category.length > 40) {
    throw new Error('图元标识或分类无效')
  }
  if (value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80)) {
    throw new Error('图元名称无效')
  }
  const maxSize = value.composition === undefined ? 1024 : 8192
  if (!finite(value.width, 16, maxSize) || !finite(value.height, 16, maxSize) || !Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 128) {
    throw new Error('图元尺寸或部件数量无效')
  }
  const partIds = new Set()
  const parts = value.parts.map((part) => {
    if (!part || !identifier(part.id) || partIds.has(part.id)) throw new Error('图元部件标识无效')
    partIds.add(part.id)
    if (part.image !== undefined) {
      const isRaster = /^data:image\/(png|jpeg);base64,/i.test(part.image)
      const isInlineSvg = /^data:image\/svg\+xml;charset=utf-8,/i.test(part.image)
      let unsafeSvg = false
      if (isInlineSvg) {
        try {
          const markup = decodeURIComponent(part.image.slice(part.image.indexOf(',') + 1))
          unsafeSvg = /<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(markup)
        } catch {
          unsafeSvg = true
        }
      }
      if (typeof part.image !== 'string' || (!isRaster && !isInlineSvg) || unsafeSvg || part.image.length > 2 * 1024 * 1024) {
        throw new Error('图片部件只接受内嵌 PNG、JPEG 或 SVG')
      }
      if (![part.x, part.y, part.width, part.height].every((item) => finite(item, 0, 1024)) || part.width === 0 || part.height === 0) {
        throw new Error('图片部件尺寸无效')
      }
      return { id: part.id, image: part.image, x: part.x, y: part.y, width: part.width, height: part.height }
    }
    if (part.text !== undefined) {
      if (typeof part.text !== 'string' || part.text.length > 200 || !finite(part.x, -1024, 1024) || !finite(part.y, -1024, 1024) || !finite(part.fontSize, 1, 256) || !paletteKeys.has(part.fill)) {
        throw new Error('文本部件无效')
      }
      return { id: part.id, text: part.text, x: part.x, y: part.y, fontSize: part.fontSize, fill: part.fill }
    }
    if (typeof part.d !== 'string' || !part.d.trim() || !paletteKeys.has(part.fill) || !paletteKeys.has(part.stroke) || !finite(part.strokeWidth, 0, 32)) {
      throw new Error('路径部件无效')
    }
    return { id: part.id, d: part.d, fill: part.fill, stroke: part.stroke, strokeWidth: part.strokeWidth }
  })
  if (!Array.isArray(value.ports) || value.ports.length > 32 || !Array.isArray(value.signals) || value.signals.length > 32) {
    throw new Error('图元端口或信号无效')
  }
  const ports = value.ports.map((port) => validateSymbolPort(port, value.width, value.height))
  if (new Set(ports.map((port) => port.id)).size !== ports.length || !value.signals.every(identifier) || new Set(value.signals).size !== value.signals.length) {
    throw new Error('图元端口或信号重复')
  }
  const equipmentType = value.equipmentType === undefined ? undefined : validateEquipmentType(value.equipmentType)
  const html = value.html !== undefined ? validateSymbolHtml(value.html) : undefined
  const svg = value.svg !== undefined ? validateSymbolSvg(value.svg) : undefined
  const chart = value.chart !== undefined ? normalizeChartSpec(value.chart) : undefined
  if (
    [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].filter(Boolean)
      .length > 1
  ) {
    throw new Error('图元模板、HTML、SVG 与图表只能四选一：同一个图元不要同时写多种配方')
  }
  // 组件图元与上面四种互斥：它画的是宿主组件，其余四种画的是资产里的源码。
  const component = value.component !== undefined ? validateSymbolComponent(value.component) : undefined
  if (component && [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].some(Boolean)) {
    throw new Error('组件图元不能再写模板、HTML、SVG 或图表：外观由宿主组件决定')
  }
  const composition = value.composition === undefined ? undefined : validateComposition(value.composition, value.code, validateDefinition, ancestors)
  if (composition && [value.template, html, svg, chart, component].some((entry) => entry !== undefined)) {
    throw new Error('复合图元不能同时声明其他渲染配方')
  }
  if (composition && (value.width !== composition.scene.width || value.height !== composition.scene.height)) {
    throw new Error('复合图元尺寸必须等于局部场景尺寸')
  }
  if (composition) validateCompositionPorts(composition, ports)
  return {
    code: value.code,
    ...(value.name ? { name: value.name } : {}),
    category: value.category,
    width: value.width,
    height: value.height,
    parts,
    ports,
    signals: [...value.signals],
    ...(equipmentType ? { equipmentType } : {}),
    ...(value.template !== undefined ? { template: validateSymbolTemplate(value.template) } : {}),
    ...(html ? { html } : {}),
    ...(svg ? { svg } : {}),
    ...(chart ? { chart } : {}),
    ...(component ? { component } : {}),
    ...(composition ? { composition } : {}),
    ...(value.assetVersion !== undefined ? { assetVersion: validateAssetVersion(value.assetVersion) } : {}),
  }
}

/** 组件键：只允许标识符形状，指向宿主在构建期注册的组件，不承载任何源码。 */
const COMPONENT_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
function validateSymbolComponent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元组件声明无效')
  }
  if (Object.keys(value).some((key) => key !== 'key')) {
    throw new Error('图元组件声明包含未支持字段')
  }
  if (typeof value.key !== 'string' || !COMPONENT_KEY.test(value.key)) {
    throw new Error('图元组件键无效：应为字母开头的标识符，指向宿主注册的组件')
  }
  return { key: value.key }
}

const TEMPLATE_PARAMETER_TYPES = new Set(['number', 'string', 'boolean'])

/**
 * 图元的模板声明：源码 + 参数默认值。这里只校验形状，语法与求值仍由
 * template/symbol-template.mjs 负责；两边不各写一份语法规则。
 */
function validateSymbolTemplate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元模板无效')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元模板源码无效')
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元模板参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元模板参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元模板参数类型无效')
    }
    const valid =
      parameter.type === 'number'
        ? typeof parameter.value === 'number' && Number.isFinite(parameter.value)
        : parameter.type === 'boolean'
          ? typeof parameter.value === 'boolean'
          : typeof parameter.value === 'string' && parameter.value.length <= 2000
    if (!valid) throw new Error('图元模板参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  return { source, parameters: normalized }
}

/**
 * HTML 图元：源码 + 参数默认值。安全清洗与求值仍在 template/html-symbol.mjs 里，
 * 这里只校验形状与「源码清洗后不能为空」，不复制一份 HTML 解析规则。
 */
function validateSymbolHtml(value) {
  const { sanitizeHtmlSymbol, HtmlSymbolError, htmlSymbolScriptVariables } =
    htmlSymbolModule
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 HTML 无效')
  }
  if (Object.keys(value).some((key) => !['source', 'parameters', 'script', 'vueSource', 'sourcePackage'].includes(key))) {
    throw new Error('图元 HTML 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 HTML 源码无效')
  }
  let cleaned
  try {
    cleaned = sanitizeHtmlSymbol(source)
  } catch (cause) {
    throw new Error(cause instanceof HtmlSymbolError ? cause.detail : cause.message ?? String(cause))
  }
  // 「有可见内容」不只看文本：图片、内联图形与控件（值来自属性）同样能排版出画面。
  const visible =
    cleaned.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '' ||
    /<(?:img|svg|rect|circle|ellipse|line|path|polygon|polyline|text)\b/i.test(cleaned) ||
    /<(?:input|select|textarea|progress|meter|canvas|details)\b/i.test(cleaned)
  const sourcePackage = value.sourcePackage === undefined ? undefined : validateSourcePackage(value.sourcePackage)
  const liveVue = (typeof value.vueSource === 'string' || sourcePackage !== undefined) && /<script\b/i.test(source) && /id=["']symbol-vue-root["']/.test(cleaned)
  if (!visible && !liveVue) {
    throw new Error('图元 HTML 清洗后没有可见内容')
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元 HTML 参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元 HTML 参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元 HTML 参数类型无效')
    }
    const valid =
      parameter.type === 'number'
        ? typeof parameter.value === 'number' && Number.isFinite(parameter.value)
        : parameter.type === 'boolean'
          ? typeof parameter.value === 'boolean'
          : typeof parameter.value === 'string' && parameter.value.length <= 2000
    if (!valid) throw new Error('图元 HTML 参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  if (value.vueSource !== undefined && typeof value.vueSource !== 'string') throw new Error('Vue 源码无效')
  const script = value.script
  if (script !== undefined) {
    if (typeof script !== 'string') {
      throw new Error('图元取值脚本无效')
    }
    try {
      htmlSymbolScriptVariables(script)
    } catch (cause) {
      throw new Error(cause instanceof Error ? cause.detail ?? cause.message : String(cause))
    }
  }
  return {
    source,
    parameters: normalized,
    ...(typeof script === 'string' && script.trim() ? { script } : {}),
    ...(typeof value.vueSource === 'string' ? { vueSource: value.vueSource } : {}),
    ...(sourcePackage ? { sourcePackage } : {})
  }
}

/**
 * SVG 图元：只保存「标准 SVG 源码」。真正的解析与取色映射在
 * template/svg-symbol.mjs；这里校验形状与不可执行内容，落库后仍以 parts 绘制。
 */
function validateSymbolSvg(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 SVG 无效')
  }
  if (Object.keys(value).some((key) => key !== 'source')) {
    throw new Error('图元 SVG 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 SVG 源码无效')
  }
  if (/<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(source)) {
    throw new Error('图元 SVG 不能包含脚本、事件、外链资源，也不接受外链图片')
  }
  return { source }
}

export { symbolPalette } from '../theme/canvas-theme.mjs'

export function findSymbol(code, catalog = INDUSTRIAL_SYMBOLS) {
  const entry = catalog.find((item) => item.code === code)
  if (!entry) {
    throw new Error('Unknown symbol: ' + code)
  }
  return entry
}

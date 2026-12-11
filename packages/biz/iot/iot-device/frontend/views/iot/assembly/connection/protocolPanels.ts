/**
 * 连接表单里**每块协议自己的摆放**（哪些字段在一起、按什么顺序）。
 *
 * 这里只回答「摆哪儿」，**不**回答「有哪些字段、取值多大、默认多少」：
 * 字段集合与取值域永远从驱动契约（`driver.options` 的 `scope: 'protocol'`）读，
 * 库里加了一个参数而这里没摆，它会自动落到末尾的「其他协议参数」组 ——
 * 漏排的症状是「参数不见了」，不是「参数填了不生效」。
 *
 * 为什么要有这一层：Modbus 的人要看「主机 / 端口 / 从站地址」一行，
 * S7 的人要看「机架 / 槽位 / 机型 / PDU」，三菱的人要看「网络号 / PC 号 / 监视定时器」。
 * 全部塞进一张按字母序的参数表，懂协议的人反而要逐条找。
 */
import { normalizeProtocolName } from '@zjarlin/plc4x-ts/shared'
import type { DriverOption, DriverOptionScope } from '../../../../../shared/assembly.ts'
import { optionsOfScope } from './parameterFields.ts'

/** 一块面板里的一格：端点（主机+端口）、串口设备名，或驱动声明里的某个参数。 */
export type PanelField = { kind: 'endpoint' } | { kind: 'serial' } | { kind: 'option'; name: string }

export interface PanelRow {
    /**
     * 这一行说的是哪件事，值是 **i18n 词条键**（`iotAssembly.panelTarget` 之类），
     * 不是文案本身：这一层是纯数据，不能带着某一种语言的字符串到处走。
     * 缺省表示不显示标题。
     */
    title?: string
    fields: PanelField[]
}

export interface ProtocolPanel {
    rows: PanelRow[]
}

/**
 * 协议族 → 面板摆放。
 *
 * 键是**驱动协议名的前缀族**（`modbus-*` / `siemens-s7*` / …）：一个族里的
 * TCP/UDP/ASCII 变体参数相同，只有传输不同，所以不该各写一份。
 */
const PANELS: ReadonlyArray<{ family: string; panel: ProtocolPanel }> = [
    {
        family: 'modbus',
        panel: {
            rows: [
                { title: 'iotAssembly.panelTarget', fields: [{ kind: 'endpoint' }, { kind: 'option', name: 'unit-id' }] },
                { title: 'iotAssembly.panelSerialLink', fields: [{ kind: 'serial' }] }
            ]
        }
    },
    {
        family: 'siemens-s7',
        panel: {
            rows: [
                {
                    title: 'iotAssembly.panelTarget',
                    fields: [
                        { kind: 'endpoint' },
                        { kind: 'option', name: 'rack' },
                        { kind: 'option', name: 'slot' }
                    ]
                },
                {
                    title: 'iotAssembly.panelSession',
                    // 机型决定握手 PDU 长度：合并成一个协议后，这里是唯一能选 S1200/1500 的地方。
                    fields: [{ kind: 'option', name: 'model' }, { kind: 'option', name: 'pdu-size' }]
                }
            ]
        }
    },
    {
        family: 'melsec-mc',
        panel: {
            rows: [
                { title: 'iotAssembly.panelTarget', fields: [{ kind: 'endpoint' }, { kind: 'option', name: 'station' }] },
                {
                    title: 'iotAssembly.panelFrame3e',
                    fields: [
                        { kind: 'option', name: 'network-no' },
                        { kind: 'option', name: 'pc-no' },
                        { kind: 'option', name: 'module-io' },
                        { kind: 'option', name: 'module-station' },
                        { kind: 'option', name: 'monitor-timer' }
                    ]
                }
            ]
        }
    },
    {
        family: 'omron-fins',
        panel: {
            rows: [
                {
                    title: 'iotAssembly.panelTargetNodes',
                    fields: [
                        { kind: 'endpoint' },
                        { kind: 'option', name: 'station' },
                        { kind: 'option', name: 'unit-number' }
                    ]
                },
                {
                    title: 'iotAssembly.panelLocalNetwork',
                    fields: [{ kind: 'option', name: 'client-node' }, { kind: 'option', name: 'network-no' }]
                }
            ]
        }
    },
    {
        family: 'ge-srtp',
        panel: { rows: [{ title: 'iotAssembly.panelTarget', fields: [{ kind: 'endpoint' }] }] }
    }
]

/**
 * `plc4x:modbus-tcp` / `s7` / `MODBUS_TCP` → 库里的规范协议名。
 *
 * 归一只有库那一份（`normalizeProtocolName()` 认 `plc4x:` 前缀、下划线与
 * `s7` / `siemens-s7` → `siemens-s7-200smart` 这类别名）；页面里再写一遍就会和库分叉。
 */
export function panelProtocolOf(code: string | undefined): string {
    return normalizeProtocolName(code ?? '')
}

/** 该协议有没有专属摆放；没有就回落到「一张通用表」。 */
export function panelOf(code: string | undefined): ProtocolPanel | undefined {
    const protocol = panelProtocolOf(code)
    if (protocol === '') return undefined
    return PANELS.find((item) => protocol === item.family || protocol.startsWith(`${item.family}-`))
        ?.panel
}

/** 面板里显式摆过位置的那些参数名（用来把未摆放的收进末尾）。 */
export function laidOutNames(panel: ProtocolPanel): readonly string[] {
    return panel.rows.flatMap((row) =>
        row.fields.flatMap((field) => (field.kind === 'option' ? [field.name] : []))
    )
}

/**
 * 一块面板的实际渲染数据：只保留**驱动真的声明了**的字段。
 *
 * 这是「布局不能创造一个字段」的判据：S7 的面板写了 `pdu-size`，但某个变体
 * 若没声明它，这一格就不出现 —— 页面上不会有一个填了也不生效的输入框。
 */
export interface RenderedRow {
    title: string | undefined
    endpoint: boolean
    serial: boolean
    options: DriverOption[]
}

export function renderPanel(
    panel: ProtocolPanel,
    scopeOptions: readonly DriverOption[],
    hasSerial: boolean
): readonly RenderedRow[] {
    const byName = new Map(scopeOptions.map((option) => [option.name, option]))
    const rows = panel.rows
        .map((row) => ({
            title: row.title,
            // 串口连接没有主机/端口：`modbus-rtu:///dev/ttyUSB0` 的 authority 段是空的，
            // 端点格子留着只会渲染两个空格子，填了也写不进地址。
            endpoint: !hasSerial && row.fields.some((field) => field.kind === 'endpoint'),
            serial: hasSerial && row.fields.some((field) => field.kind === 'serial'),
            options: row.fields.flatMap((field) => {
                if (field.kind !== 'option') return []
                const option = byName.get(field.name)
                return option === undefined ? [] : [option]
            })
        }))
        .filter((row) => row.endpoint || row.serial || row.options.length > 0)
    // 契约里有、摆放里没写到的参数：收在末尾，保证「库加了参数界面立刻能配」。
    const placed = new Set(laidOutNames(panel))
    const rest = scopeOptions.filter((option) => !placed.has(option.name))
    return rest.length === 0
        ? rows
        : [...rows, { title: 'iotAssembly.otherProtocolParameters', endpoint: false, serial: false, options: rest }]
}

/**
 * 串口链路这一格里的参数：波特率 → 数据位 → 停止位 → 校验位。
 *
 * 与设备名放在同一格里，是因为它们回答的是同一个问题：「这条串口线怎么接」。
 * 分成两块（设备名在上面、波特率在下面另一个组件里）会让「串口链路」这一行
 * 看起来只有一个框，而旁边的框属于谁没有说明。
 *
 * 判据是契约的 `link`，**不是** `transport === 'serial'`：建链超时 / 往返超时 /
 * 断链重连同样带 `transport: 'serial'`，但它们是链路上的行为，不是接线方式。
 * 一刀切会把它们挪进「串口链路」，于是同一个「建链超时」在 TCP 表单里位于
 * 「传输参数」、在串口表单里位于「串口链路」—— 现场每找一次就浪费一次时间。
 */
export function serialLinkOptions(options: readonly DriverOption[]): readonly DriverOption[] {
    return optionsOfScope(options, 'transport').filter(
        (option) => option.transport === 'serial' && option.link === true
    )
}

/** 某一作用域下、这条连接用得上的参数（传输标签过滤与 `ConnectionOptions` 同一口径）。 */
export function scopedOptions(
    options: readonly DriverOption[],
    scope: DriverOptionScope,
    transport: string | undefined
): readonly DriverOption[] {
    return optionsOfScope(options, scope).filter(
        (option) => option.transport === undefined || option.transport === transport
    )
}

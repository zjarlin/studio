/** 从别的设备拷贝装配（组件实例 + 点位/动作/事件绑定）到当前设备草稿。 */
import type {
  ActionBinding,
  AssemblyConfiguration,
  ComponentInstance,
  ConnectionConfiguration,
  EventBinding,
  PropertyConfiguration
} from '../shared/types'

/** 连接映射里「不复用、按来源新建副本」的取值。 */
export const COPY_CONNECTION: '__copy__'

export function connectionSignature(
  connection: ConnectionConfiguration | null | undefined
): string

export function defaultConnectionMapping(
  source: Pick<AssemblyConfiguration, 'connections'> | null | undefined,
  target: Pick<AssemblyConfiguration, 'connections'> | null | undefined
): Record<string, string>

export interface CopySummary {
  mode: 'append' | 'replace'
  components: number
  properties: number
  actions: number
  events: number
  renumbered: { from: string; to: string }[]
  /**
   * 目标上已存在、且没有任何绑定引用、连接也没被改成别的线的「空实例」：
   * 沿用它的实例键，把来源的连接与点位挂上去，而不是再建一台重编号的副本。
   *
   * 从产品模板套出来的设备就是这种形状（清单里有表、还没接线），
   * 重编号会得到两行同一台表，只有一行有点位。
   *
   * 只在真的把来源连接挂上去时记录（来源那台也没接线时目标是原样，说「填进去了」是假话）。
   */
  reused: string[]
  connections: {
    sourceId: string
    sourceName: string
    sourceAddress: string
    driverId: string
    protocolCode: string
    /** `reuse` 复用本设备已有连接；`copy` 在草稿里新建一条副本（`draft:copy:n`）。 */
    action: 'reuse' | 'copy'
    targetId: string
    /**
     * 落地那条连接的启用状态。
     *
     * 副本恒为 `false`：端点是另一个现场的事实，没人核对过就启用采集等于拿别人的 IP
     * 开始轮询。复用则是本设备已有的线，照实报告它原本开没开。
     */
    enabled: boolean
  }[]
  /**
   * 落地后端点与本设备已有连接（`existing`）或另一份新副本（`copy`）完全相同的行。
   *
   * 不改用户选择、只在界面上提示：采集 worker 会对每条启用的连接各轮询一遍，
   * 两条同端点连接等于把同一批寄存器读两次。
   */
  duplicateCopies: {
    sourceId: string
    sourceName: string
    /** `existing`：本设备已有这条端点；`copy`：本次另一份副本已经是这个端点。 */
    kind: 'existing' | 'copy'
    targetId: string
  }[]
  /**
   * 引用的连接在目标设备上找不到映射，因而没有拷贝的行数。
   *
   * 也包括「动作步骤 / 事件条件引用的属性因连接缺失没落地」而一并跳过的动作与事件 ——
   * 不跳过它们，保存期会以「引用的属性尚未绑定 / 不可读」回滚整次保存。
   */
  dropped: { properties: number; actions: number; events: number }
  /** 目标已有同键绑定而被保留（未覆盖）的行数。 */
  duplicates: { properties: number; actions: number; events: number }
  /**
   * 本设备已有实例的物模型里没有这一项（组件后来发过新版本、设备仍指向旧版本）：
   * 挂上去也不会在接入页显示，保存期还会以「属性不存在」整体回滚，所以跳过。
   *
   * 同样包含「引用的属性被跳过」因而放弃的动作与事件。
   */
  missing: { properties: number; actions: number; events: number }
  /** 被跳过的具体绑定键（界面逐条列出，光有计数看不出是哪一个）。 */
  missingKeys: string[]
  /**
   * 本体（无前缀命名空间）的处置：
   * - `copied`：本设备原本没有本体，来源整段搬过来（含本体连接）；
   * - `merged`：本设备已有本体，来源的无前缀绑定逐条按本设备的能力清单并入；
   * - `skipped`：本设备已有本体、调用方又没给能力清单，无从判断能安放哪些，整段跳过；
   * - `none`：来源没有本体。
   */
  core: 'copied' | 'merged' | 'skipped' | 'none'
  /** 因本体整段跳过（`core === 'skipped'`）而丢掉的无前缀绑定条数。 */
  corePoints: number
  /**
   * 这份结果是否真的改动了草稿（按键名归一后逐字段比较）。
   *
   * 界面用它决定「应用到草稿」能不能点。**不要**自己写
   * `components + reused.length > 0`：来源只有本体模型与本体点位（改造前建立的设备、
   * 一台 PLC 直连的简单设备）时两者都是 0，可点位、连接与模型其实都会落地。
   */
  changed: boolean
}

export function planAssemblyCopy(
  source: Pick<
    AssemblyConfiguration,
    'modelId' | 'protocol' | 'privateModel' | 'connectionId' | 'components' | 'connections' | 'properties' | 'actions' | 'events'
  > | null | undefined,
  target: AssemblyConfiguration | null | undefined,
  options?: {
    mode?: 'append' | 'replace'
    connections?: Record<string, string>
    /**
     * 本设备**已有**实例各自的能力标识，**按 WoT 三段分开**。
     *
     * 分三段而不是合成一个并集：属性与动作可以同名（住在不同对象里），后端也按
     * `kind:key` 判冲突；合成并集会把「有同名属性、没有这个动作」误判成存在。
     *
     * 传了才过滤：某个绑定在本设备这一台的物模型里不存在时跳过并计入 `summary.missing`。
     * 不传表示「不判」，用于没有模型文档可查的场景（纯逻辑测试）。
     */
    instanceIdentifiers?: Record<
      string,
      { properties: string[]; actions: string[]; events: string[] }
    >
    /**
     * 本设备**本体**（无前缀命名空间）能接受的三段标识。
     *
     * 只在「本设备已经有一份真的能力清单」（选中了物模型，或定义了私有能力）时给：
     * 来源的无前缀绑定要逐条判「这台设备这份模型里有没有这个键」。不给时
     * （`core === 'skipped'`）整段跳过 —— 从前连给都没地方给，于是两台同型号设备的
     * 地址表一条也抄不过来。
     *
     * 只定了协议、还没选模型时**不要**给空清单：那会把每条点位都判成「切模型版本就好」，
     * 而真正的原因是本设备还没选物模型。
     */
    coreIdentifiers?: { properties: string[]; actions: string[]; events: string[] }
  }
): { configuration: AssemblyConfiguration; summary: CopySummary }

export type { ComponentInstance, PropertyConfiguration, ActionBinding, EventBinding }

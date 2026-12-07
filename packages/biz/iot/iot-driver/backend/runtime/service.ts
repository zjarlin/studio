/**
 * 运行期驱动的作者面服务（`/iot/driver/runtime`）。
 *
 * ## 职责边界
 *
 * 这一层只回答「这份源码能不能成为一条驱动、这一行现在能不能改 / 启 / 删」，
 * 并把结果映射成浏览器安全的 `RuntimeDriverVO`。SQL 在 `repository.ts`，
 * 源码编译与声明提取在 `@zjarlin/plc4x-ts` 的 `loadDriverSource()`，HTTP 语义
 * 在 `controller/runtime-driver-controller.ts`。三处各有一份真源，不互相复制。
 *
 * ## 为什么内置行与运行期行合成一个列表
 *
 * 页面是一张矩阵：「平台现在有哪些驱动」必须一眼看全。把内置行留在目录端点、
 * 运行期行另开一张表，用户会以为是两个互不相干的注册表，而实际上一份协议名
 * 只能有一条实现（保存期拒绝与内置同名）。所以 `list()` 把两边的**声明**合成
 * 一个稳定排序的数组；内置行是用 `BUILTIN_DRIVERS` 直接得到的，没有源码、没有
 * 可写的版本，`id` 用 `builtin:<protocol>` 前缀标明只读。
 *
 * ## 保存、校验、启用为什么都要执行源码
 *
 * 只做语法检查 / 正则提取会在三处产生不同结论：保存时说「合法」、启用时工厂抛错、
 * worker 启动时又失败一次。三处都走 `loadDriverSource()`，代价是每次保存都要执行
 * 作者代码，收益是「保存通过」与「能进采集」是同一个判据。列表读取**不**执行源码：
 * 那会把一次浏览变成所有人可触发的代码执行，声明快照就是为这条路径落库的。
 *
 * ## 为什么协议名在更新时不可改
 *
 * 协议名是装配连接、点位地址与平台 `driverId` 的对齐键。允许改名等于把库里的
 * 每一处 `plc4x:<旧名>` 静默挂空，而且没有任何外键能拦住它。需要换协议时新建一行，
 * 让旧行继续按原协议提供回退。源码里改了 `protocol` 也按同一理由拒绝。
 */
import { createHash, randomUUID } from 'node:crypto'
import { BUILTIN_DRIVERS, DriverSourceError, describeDriverRegistry, loadDriverSource, RUNTIME_DRIVER_TEMPLATE } from '@zjarlin/plc4x-ts'
import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { Db } from '@zjarlin/grm-db/backend'
import type {
  RuntimeDriverDescriptor,
  RuntimeDriverDiagnostic,
  RuntimeDriverOrigin,
  RuntimeDriverTemplateVO,
  RuntimeDriverValidationVO,
  RuntimeDriverVO,
  RuntimeDriverWriteBody,
} from '../../shared/runtime-driver.ts'
import {
  DriverSourceStoreError,
  deleteDriverSourceRow,
  findDriverSourceRow,
  insertDriverSource,
  listDriverSourceRows,
  setDriverSourceEnabled,
  updateDriverSourceRow,
  type DriverSourceDbPort,
  type DriverSourceRow,
} from './repository.ts'
import {
  libraryDescriptorOf,
  parseStoredDescriptor,
  runtimeDescriptorOfLibrary,
  serializeRuntimeDescriptor,
} from './descriptor.ts'

/** 一行运行期驱动被拒绝的原因分类；控制器据此选 HTTP 状态。 */
export type RuntimeDriverServiceErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'SOURCE_INVALID'
  | 'PROTOCOL_CONFLICT'
  | 'PROTOCOL_IMMUTABLE'
  | 'ENABLED'
  | 'VERSION_CONFLICT'
  | 'BUILTIN'

export class RuntimeDriverServiceError extends Error {
  constructor(
    readonly code: RuntimeDriverServiceErrorCode,
    message: string,
    readonly diagnostic?: RuntimeDriverDiagnostic | undefined,
  ) {
    super(message)
    this.name = 'RuntimeDriverServiceError'
  }
}

/** 内置行：声明来自库的静态注册表，没有源码与版本。 */
const BUILTIN_DESCRIPTORS = describeDriverRegistry(BUILTIN_DRIVERS)

/**
 * `loadDriverSource()` 的结果里，驱动本体与声明都要。
 *
 * 保存只需要声明；启用不额外建链。这里仍单独取 `descriptor` 而不是重新 describe：
 * 加载器已经做了同一件事，重复一次只会给「两份声明不一致」留下窗口。
 */
interface ValidatedSource {
  readonly descriptor: RuntimeDriverDescriptor
  readonly source: string
  readonly hash: string
}

/** 源码校验的两种结论。失败也带完整诊断，控制器原样回 200。 */
type CompileResult =
  | { readonly ok: true; readonly value: ValidatedSource }
  | { readonly ok: false; readonly diagnostic: RuntimeDriverDiagnostic }

/** 仓储端口在本文件里的别名：service 只依赖连接，不依赖整张 Db。 */
type DriverSourceStore = DriverSourceDbPort

/** 采集 worker 的装载输入；与 `iot-device` 的 `RuntimeDriverSource` 结构兼容。 */
export interface EnabledSourceForWorker {
  readonly id: string
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: RuntimeDriverDescriptor
  readonly version: number
  readonly hash: string
}

/** 内置行的查询键前缀。它是跨层契约：页面与写接口都按它识别只读行。 */
const BUILTIN_PREFIX = 'builtin:'

export class RuntimeDriverService {
  constructor(private readonly db: DriverSourceStore) {}

  /** 矩阵数据：内置声明 + 运行期行（含坏声明降级）。 */
  async list(): Promise<RuntimeDriverVO[]> {
    const rows = await listDriverSourceRows(this.db as DriverSourceStore)
    const builtin = BUILTIN_DESCRIPTORS.map(builtinVoOf)
    const runtime = rows.map((row) => runtimeVoOf(row))
    return [...builtin, ...runtime].sort((a, b) =>
      a.protocol.localeCompare(b.protocol) || a.id.localeCompare(b.id)
    )
  }

  /** 运行期行的编辑数据；内置 id 不存在（页面不应该请求它）。 */
  async get(id: string): Promise<RuntimeDriverVO> {
    assertRuntimeId(id)
    const row = await findDriverSourceRow(this.db as DriverSourceStore, id)
    if (row === null) throw new RuntimeDriverServiceError('NOT_FOUND', `运行期驱动不存在：${id}`)
    return runtimeVoOf(row, true)
  }

  template(): RuntimeDriverTemplateVO {
    return { template: RUNTIME_DRIVER_TEMPLATE }
  }

  /**
   * 校验一段源码，**不写库**。
   *
   * 失败返回 `valid:false + diagnostic`，不是抛业务错：页面要持续显示「这一版现在
   * 能不能保存」，把它做成 400 会让请求拦截器弹提示条，而用户还在输入。
   * 只有输入形状完全不对（不是对象 / 源码不是字符串）才抛 `INVALID_INPUT`。
   */
  async validate(body: RuntimeDriverWriteBody): Promise<RuntimeDriverValidationVO> {
    const source = sourceOf(body)
    const compiled = await compile(source)
    if (compiled.ok) {
      return { valid: true, descriptor: compiled.value.descriptor }
    }
    return { valid: false, diagnostic: compiled.diagnostic }
  }

  /** 新建草稿。新行恒停用；协议名来自源码，不接受调用方另填。 */
  async create(body: RuntimeDriverWriteBody): Promise<RuntimeDriverVO> {
    const source = sourceOf(body)
    const name = nameOf(body)
    const compiled = await compile(source)
    if (!compiled.ok) {
      throw new RuntimeDriverServiceError('SOURCE_INVALID', compiled.diagnostic.message, compiled.diagnostic)
    }
    const descriptor = compiled.value.descriptor
    const id = randomUUID()
    try {
      await insertDriverSource(this.db as DriverSourceStore, {
        id,
        protocol: descriptor.protocol,
        name: name ?? descriptor.protocol,
        source,
        descriptor: serializeRuntimeDescriptor(descriptor),
        hash: compiled.value.hash,
      })
    } catch (error) {
      throw translateStoreError(error, descriptor.protocol)
    }
    return await this.get(id)
  }

  /**
   * 更新草稿 / 启用行。
   *
   * 协议名不可改：运行期源码驱动的协议是外部引用键（装配连接、点位地址）。
   * 显示名可以单独改，源码相同则保留启用状态；源码变化会强制停用并提升版本。
   *
   * `expectedVersion` 缺省取「本次请求开始时读到的那一版」：浏览器与服务端读到的
   * 都是同一份，发生并发写时后提交的一方拿到 409。页面目前上传的是 `id`，没有
   * 单独带版本字段；服务端先读当前行，再把这个版本作为条件写回去，这仍能拦住
   * 「两次读、一次写之间被第三个人改掉」的窗口。
   */
  async update(id: string, body: RuntimeDriverWriteBody): Promise<RuntimeDriverVO> {
    assertRuntimeId(id)
    const current = await findDriverSourceRow(this.db as DriverSourceStore, id)
    if (current === null) throw new RuntimeDriverServiceError('NOT_FOUND', `运行期驱动不存在：${id}`)
    const source = sourceOf(body)
    const compiled = await compile(source)
    if (!compiled.ok) {
      throw new RuntimeDriverServiceError('SOURCE_INVALID', compiled.diagnostic.message, compiled.diagnostic)
    }
    const descriptor = compiled.value.descriptor
    if (descriptor.protocol !== current.protocol) {
      throw new RuntimeDriverServiceError(
        'PROTOCOL_IMMUTABLE',
        `协议名不可修改（当前 ${current.protocol}，新源码声明 ${descriptor.protocol}）；需要换协议时请新建一条驱动`,
      )
    }
    const sourceChanged = compiled.value.hash !== current.hash
    const name = nameOf(body) ?? (sourceChanged ? descriptor.protocol : current.name)
    const affected = await updateDriverSourceRow(this.db as DriverSourceStore, {
      id,
      protocol: descriptor.protocol,
      name,
      source,
      descriptor: serializeRuntimeDescriptor(descriptor),
      hash: compiled.value.hash,
      sourceChanged,
      expectedVersion: current.version,
    }).catch((error: unknown) => {
      throw translateStoreError(error, descriptor.protocol)
    })
    if (affected === 0) {
      throw new RuntimeDriverServiceError('VERSION_CONFLICT', '驱动已被其他成员修改，请刷新后重试')
    }
    return await this.get(id)
  }

  /**
   * 启用：重新执行源码并从**这次**装载结果写回声明。
   *
   * 不直接信任库里的 `descriptor`：保存之后库或运行时升级都可能让声明漂移，
   * 页面点启用正是「我要按现在这份源码跑」的确认动作。源码执行失败则不置位。
   * 已启用行重复启用返回当前行，不做版本推进（幂等）。
   */
  async enable(id: string): Promise<RuntimeDriverVO> {
    assertRuntimeId(id)
    const current = await findDriverSourceRow(this.db as DriverSourceStore, id)
    if (current === null) throw new RuntimeDriverServiceError('NOT_FOUND', `运行期驱动不存在：${id}`)
    if (current.enabled !== 0) return runtimeVoOf(current, true)
    const compiled = await compile(current.source)
    if (!compiled.ok) {
      throw new RuntimeDriverServiceError('SOURCE_INVALID', compiled.diagnostic.message, compiled.diagnostic)
    }
    const descriptor = compiled.value.descriptor
    if (descriptor.protocol !== current.protocol) {
      throw new RuntimeDriverServiceError(
        'PROTOCOL_IMMUTABLE',
        `协议名不可修改（当前 ${current.protocol}，源码声明 ${descriptor.protocol}）`,
      )
    }
    if (compiled.value.hash !== current.hash) {
      // 源码在保存后被手工改过（或保存时哈希算法不同）：不允许把一份**没有经过保存**
      // 的源码直接启用。改为写回草稿并报冲突，让作者显式保存、再启用。
      await updateDriverSourceRow(this.db as DriverSourceStore, {
        id,
        protocol: current.protocol,
        name: current.name,
        source: current.source,
        descriptor: serializeRuntimeDescriptor(descriptor),
        hash: compiled.value.hash,
        sourceChanged: true,
        expectedVersion: current.version,
      }).catch((error: unknown) => {
        throw translateStoreError(error, current.protocol)
      })
      throw new RuntimeDriverServiceError('VERSION_CONFLICT', '源码与已保存的哈希不一致，已刷新为草稿；请重新校验后启用')
    }
    const affected = await setDriverSourceEnabled(
      this.db as DriverSourceStore,
      id,
      true,
      current.version,
    )
    if (affected === 0) {
      throw new RuntimeDriverServiceError('VERSION_CONFLICT', '驱动已被其他成员修改，请刷新后重试')
    }
    return await this.get(id)
  }

  /** 停用；已停用行幂等返回。 */
  async disable(id: string): Promise<RuntimeDriverVO> {
    assertRuntimeId(id)
    const current = await findDriverSourceRow(this.db as DriverSourceStore, id)
    if (current === null) throw new RuntimeDriverServiceError('NOT_FOUND', `运行期驱动不存在：${id}`)
    if (current.enabled === 0) return runtimeVoOf(current, true)
    const affected = await setDriverSourceEnabled(
      this.db as DriverSourceStore,
      id,
      false,
      current.version,
    )
    if (affected === 0) {
      throw new RuntimeDriverServiceError('VERSION_CONFLICT', '驱动已被其他成员修改，请刷新后重试')
    }
    return await this.get(id)
  }

  /** 删除草稿；启用行拒绝，先停用再删。 */
  async remove(id: string): Promise<void> {
    assertRuntimeId(id)
    const current = await findDriverSourceRow(this.db as DriverSourceStore, id)
    if (current === null) throw new RuntimeDriverServiceError('NOT_FOUND', `运行期驱动不存在：${id}`)
    if (current.enabled !== 0) {
      throw new RuntimeDriverServiceError('ENABLED', `驱动 ${current.protocol} 仍在启用中，请先停用再删除`)
    }
    await deleteDriverSourceRow(this.db as DriverSourceStore, id)
  }

  /**
   * 采集 worker 的装载输入：启用行的声明快照 → `RuntimeDriverSource`。
   *
   * `descriptor` 是 worker 侧装载的**比对基线**（版本 + 哈希）。真正的驱动对象
   * 由 `PlcRuntime` 从源码重新装载；这里不预编译，避免在 HTTP / worker 两个
   * 进程里各执行一次作者代码。坏声明抛错，让 worker 启动日志点名协议。
   */
  async enabledSources(): Promise<readonly EnabledSourceForWorker[]> {
    const rows = await listDriverSourceRows(this.db as DriverSourceStore)
    return rows.filter((row) => row.enabled !== 0).map((row) => {
      let descriptor: RuntimeDriverDescriptor
      try {
        descriptor = parseStoredDescriptor(row.descriptor, row.protocol)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`已启用的驱动 ${row.protocol} 的声明不可用：${message}`)
      }
      return {
        id: row.id,
        protocol: row.protocol,
        name: row.name,
        source: row.source,
        version: row.version,
        hash: row.hash,
        descriptor,
      }
    })
  }
}


/** 一行的声明快照解析不出时，矩阵仍要显示这条记录（红色标记）。 */
function runtimeVoOf(row: DriverSourceRow, includeSource = false): RuntimeDriverVO {
  const base = {
    id: row.id,
    origin: 'runtime' as const,
    protocol: row.protocol,
    name: row.name || row.protocol,
    version: row.version,
    hash: row.hash,
    enabled: row.enabled !== 0,
    ...(row.create_time === '' ? {} : { createTime: row.create_time }),
    ...(row.update_time === '' ? {} : { updateTime: row.update_time }),
    ...(includeSource ? { source: row.source } : {}),
  }
  try {
    const descriptor = parseStoredDescriptor(row.descriptor, row.protocol)
    return {
      ...base,
      transportKind: descriptor.transportKind,
      capabilities: descriptor.capabilities,
      descriptor,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ...base, validationError: message }
  }
}

/** 内置行：声明来自 `describeDriverRegistry()`，没有源码与版本。 */
function builtinVoOf(descriptor: PlcDriverDescriptor): RuntimeDriverVO {
  return {
    id: `${BUILTIN_PREFIX}${descriptor.protocol}`,
    origin: 'builtin',
    protocol: descriptor.protocol,
    name: descriptor.protocol,
    version: 0,
    hash: '',
    enabled: true,
    transportKind: descriptor.transportKind,
    capabilities: descriptor.capabilities,
    descriptor: runtimeDescriptorOfLibrary(descriptor),
  }
}

/** 写接口只接受落库 UUID；`builtin:` 是只读行的契约前缀，不能被写。 */
function assertRuntimeId(id: string): void {
  if (typeof id !== 'string' || id.trim() === '') {
    throw new RuntimeDriverServiceError('INVALID_INPUT', '驱动标识不能为空')
  }
  if (id.startsWith(BUILTIN_PREFIX)) {
    throw new RuntimeDriverServiceError('BUILTIN', '内置驱动是只读的，不能编辑、启用或删除')
  }
}

function sourceOf(body: RuntimeDriverWriteBody): string {
  if (typeof body !== 'object' || body === null || typeof body.source !== 'string') {
    throw new RuntimeDriverServiceError('INVALID_INPUT', '请求体必须包含字符串字段 source')
  }
  return body.source
}

function nameOf(body: RuntimeDriverWriteBody): string | undefined {
  if (body.name === undefined) return undefined
  if (typeof body.name !== 'string') {
    throw new RuntimeDriverServiceError('INVALID_INPUT', '字段 name 必须是字符串')
  }
  const trimmed = body.name.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 编译并执行作者源码，返回声明与内容哈希。所有诊断都在这里归一。 */
async function compile(source: string): Promise<CompileResult> {
  const hash = createHash('sha256').update(source, 'utf8').digest('hex')
  try {
    const loaded = await loadDriverSource(source)
    const descriptor = runtimeDescriptorOfLibrary(loaded.descriptor)
    if (BUILTIN_DESCRIPTORS.some((item) => item.protocol === descriptor.protocol)) {
      return {
        ok: false,
        diagnostic: {
          code: 'DUPLICATE_PROTOCOL',
          message: `协议 ${descriptor.protocol} 与内置驱动同名；运行期驱动不能覆盖内置实现`,
        },
      }
    }
    return { ok: true, value: { descriptor, source, hash } }
  } catch (error) {
    if (error instanceof DriverSourceError) {
      return {
        ok: false,
        diagnostic: {
          code: error.code,
          message: error.message,
          ...(error.line === undefined ? {} : { line: error.line }),
        },
      }
    }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, diagnostic: { code: 'INVALID_DRIVER', message } }
  }
}

/**
 * 仓储冲突 → 业务错误。
 *
 * 唯一索引是协议名的最终判据：预查与插入之间的窗口里，两个并发请求都能查到
 * 「没有」。这里只翻译，不再查一遍。
 */
function translateStoreError(error: unknown, protocol: string): RuntimeDriverServiceError {
  if (error instanceof RuntimeDriverServiceError) return error
  if (error instanceof DriverSourceStoreError) {
    if (error.kind === 'duplicateProtocol') {
      return new RuntimeDriverServiceError('PROTOCOL_CONFLICT', `协议 ${protocol} 已有一条运行期驱动`)
    }
    if (error.kind === 'versionConflict') {
      return new RuntimeDriverServiceError('VERSION_CONFLICT', '驱动已被其他成员修改，请刷新后重试')
    }
    return new RuntimeDriverServiceError('NOT_FOUND', error.message)
  }
  const candidate = error as { code?: unknown; message?: unknown } | null
  const code = typeof candidate === 'object' && candidate !== null ? String(candidate.code ?? '') : ''
  if (code === '23505' || code === 'SQLITE_CONSTRAINT' || code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return new RuntimeDriverServiceError('PROTOCOL_CONFLICT', `协议 ${protocol} 已有一条运行期驱动`)
  }
  return new RuntimeDriverServiceError(
    'INVALID_INPUT',
    error instanceof Error ? error.message : String(error),
  )
}

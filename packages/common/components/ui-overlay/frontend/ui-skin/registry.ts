import { shallowRef, type Component, type InjectionKey } from 'vue'

/** 皮肤名称：设置里 `uiStyle` 的取值。 */
export type UiSkinName = string

/**
 * 一件无头组件在某套皮肤下的视觉实现。
 *
 * `props` 按无头接口声明，不包含皮肤私有参数（如 Element Plus 的 `header-class`）；
 * 皮肤只负责把无头 props 画成自己的 DOM，交互与结构由调用方（无头组件）持有。
 */
export type SkinComponent = Component

export interface UiSkinDescriptor {
  readonly name: UiSkinName
  /** 设置页展示的稳定名称；产品名可直出，普通文案应在设置层走 i18n。 */
  readonly label: string
  /** 排序值越小越靠前；缺省按名称排序。 */
  readonly order?: number
  readonly description?: string
}

export interface UiSkinOption extends UiSkinDescriptor {
  readonly active: boolean
}

export interface UiSkin extends UiSkinDescriptor {
  /** 皮肤名 -> 组件；键就是无头组件名（`Button`、`Dialog`…）。 */
  readonly components: Readonly<Record<string, SkinComponent>>
  /**
   * 皮肤 CSS 的挂载函数；返回卸载函数。
   * 只有在皮肤被选中时才调用，切换时必须先卸载旧皮肤，避免两套全局样式同时命中 `.el-*`。
   */
  readonly installStyles?: () => () => void
  /** 非组件型能力（消息、确认框、通知）的适配器；无头 API 通过当前活动皮肤转发。 */
  readonly services?: Readonly<Record<string, unknown>>
}

export interface UiMessageService {
  success(message: unknown, options?: unknown): unknown
  warning(message: unknown, options?: unknown): unknown
  error(message: unknown, options?: unknown): unknown
  info(message: unknown, options?: unknown): unknown
  closeAll(): void
}

export type UiMessageBoxAction = 'confirm' | 'cancel' | 'close'

export interface UiMessageBoxResult {
  readonly value: string
  readonly action: UiMessageBoxAction
}

export interface UiMessageBoxService {
  alert(message: string, title?: string, options?: Record<string, unknown>): Promise<UiMessageBoxResult>
  confirm(message: string, title?: string, options?: Record<string, unknown>): Promise<UiMessageBoxResult>
  prompt(message: string, title?: string, options?: Record<string, unknown>): Promise<UiMessageBoxResult>
}

export interface UiNotificationService {
  success(options: unknown): unknown
  warning(options: unknown): unknown
  error(options: unknown): unknown
  info(options: unknown): unknown
  closeAll(): void
}

/**
 * 无头 loading 服务：皮肤提供显示/隐藏实现，`v-loading` 指令与命令式调用都只调它。
 * `show` 返回卸载函数（移除遮罩、恢复原状）。
 */
export interface UiLoadingService {
  show(target: HTMLElement, options?: UiLoadingOptions): () => void
}

export interface UiLoadingOptions {
  text?: string
  background?: string
}

export const UI_SKIN: InjectionKey<UiSkinRegistry> = Symbol('zjarlin.ui.skin')

/**
 * 皮肤注册表：策略模式的唯一入口。
 *
 * 组件实现（`@zjarlin/ui-overlay` 的无头层、`@zjarlin/ui-primitives` 等）不直接 import
 * 具体视觉库；它们通过 `useUiSkin()` 拿当前皮肤，由 `resolveSkinComponent` 取实现。
 * 注册与激活状态使用 Vue 的浅层响应式引用，已挂载的无头组件会在切换时重新解析实现。
 */
export class UiSkinRegistry {
  private readonly skins = shallowRef<ReadonlyMap<UiSkinName, UiSkin>>(new Map())
  private readonly activatedName = shallowRef<UiSkinName>()
  private uninstall: (() => void) | undefined

  register(skin: UiSkin): () => void {
    const next = new Map(this.skins.value)
    next.set(skin.name, skin)
    this.skins.value = next
    if (this.activatedName.value === skin.name) {
      this.installSkinStyles(skin)
    }
    return () => {
      if (this.skins.value.get(skin.name) !== skin) {
        return
      }
      const remaining = new Map(this.skins.value)
      remaining.delete(skin.name)
      this.skins.value = remaining
      if (this.activatedName.value === skin.name) {
        this.uninstallSkinStyles()
        this.activatedName.value = undefined
      }
    }
  }

  list(): readonly UiSkinName[] {
    return this.descriptors().map(({ name }) => name)
  }

  /** 按秩序列出当前已安装适配器，并附带激活状态，供设置页直接生成选项。 */
  descriptors(): readonly UiSkinOption[] {
    return [...this.skins.value.values()]
      .map((skin) => ({
        name: skin.name,
        label: skin.label,
        order: skin.order,
        description: skin.description,
        active: this.activatedName.value === skin.name,
      }))
      .sort((left, right) => {
        const byOrder = Number(left.order ?? 0) - Number(right.order ?? 0)
        return byOrder || left.name.localeCompare(right.name)
      })
  }

  has(name: UiSkinName | undefined): name is UiSkinName {
    return name !== undefined && this.skins.value.has(name)
  }

  get(name: UiSkinName | undefined): UiSkin | undefined {
    return name === undefined ? undefined : this.skins.value.get(name)
  }

  active(): UiSkin | undefined {
    return this.get(this.activatedName.value)
  }

  service<T>(name: string): T | undefined {
    return this.active()?.services?.[name] as T | undefined
  }

  requireService<T>(name: string): T {
    const found = this.service<T>(name)
    if (found === undefined) {
      throw new Error(`当前 UI 皮肤「${this.activatedName.value ?? '未激活'}」缺少服务 ${name}`)
    }
    return found
  }

  /**
   * 切换皮肤。`name` 不在注册表里时清空当前皮肤（由调用方回退到默认皮肤）。
   * 同一皮肤重复设置是幂等的：不卸载重挂样式。
   */
  activate(name: UiSkinName | undefined): void {
    if (this.activatedName.value === name) {
      return
    }
    this.uninstallSkinStyles()
    this.activatedName.value = name
    const skin = this.get(name)
    if (skin) {
      this.installSkinStyles(skin)
    }
  }

  dispose(): void {
    this.uninstallSkinStyles()
    this.activatedName.value = undefined
    if (activeRegistry === this) {
      activeRegistry = undefined
    }
  }

  private installSkinStyles(skin: UiSkin): void {
    this.uninstallSkinStyles()
    this.uninstall = skin.installStyles?.()
  }

  private uninstallSkinStyles(): void {
    this.uninstall?.()
    this.uninstall = undefined
  }
}

export function resolveSkinComponent(
  registry: UiSkinRegistry,
  name: string,
): SkinComponent | undefined {
  return registry.active()?.components[name]
}

/** 皮肤分发的组合式入口：无头组件在 setup 里取一次，运行期不会换皮肤以外的状态。 */
export function createSkinResolver(registry: UiSkinRegistry) {
  return (name: string) => resolveSkinComponent(registry, name)
}


let activeRegistry: UiSkinRegistry | undefined

/** 命令式 API（如 UiMessage）无法 inject，由 UiSkinPlugin 安装时登记当前应用注册表。 */
export function setActiveUiSkinRegistry(registry: UiSkinRegistry | undefined): void {
  activeRegistry = registry
}

export function currentUiSkinRegistry(): UiSkinRegistry {
  if (!activeRegistry) {
    throw new Error('未提供 UI 皮肤注册表：请先安装 UiSkinPlugin')
  }
  return activeRegistry
}

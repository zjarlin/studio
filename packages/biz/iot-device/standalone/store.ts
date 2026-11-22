import type { EntityId, EntityRecord, TreeNode } from '../shared/index.ts'

/**
 * 独立形态的数据快照。
 *
 * 刻意只是一个**普通 JSON 对象**，不是 ORM、不是 schema、不是查询语言：
 * 消费方要接自己的数据库（IndexedDB、SQLite WASM、PostgREST、甚至一个文件），
 * 只需要实现 `load()` / `save()` 两个方法，把这份快照读出来、写回去。
 * 这是本包能「给个数据库连接就能跑」的最小接口 —— 再小就只剩「不许存」，
 * 再大就要替消费方决定用什么存储引擎。
 */
export interface IotDeviceSnapshot {
  products: EntityRecord[]
  devices: EntityRecord[]
  productCategories: CategoryRecord[]
  deviceCategories: CategoryRecord[]
  /** 自增序号：没有后端序列，编号由本层发放，保证刷新前后稳定。 */
  sequence: number
}

/** 分类节点：`parentId` 是唯一的层级信息，树是算出来的，不是存下来的。 */
export interface CategoryRecord extends EntityRecord {
  parentId?: EntityId | null
  sort?: number
  children?: CategoryRecord[]
}

/**
 * 消费方提供的持久化适配器。
 *
 * 不给就退化成内存（刷新即回初始数据）—— 这是有意为之：让「先跑起来看效果」
 * 不需要任何存储配置，等真要用再补一个 `load/save`。
 */
export interface IotDeviceStore {
  load(): Promise<IotDeviceSnapshot | undefined> | IotDeviceSnapshot | undefined
  save(snapshot: IotDeviceSnapshot): Promise<void> | void
}

/** 空快照：首次运行时的起点，也是「重置数据」的落点。 */
export function emptySnapshot(): IotDeviceSnapshot {
  return { products: [], devices: [], productCategories: [], deviceCategories: [], sequence: 1 }
}

/** 内存适配器：`createMemoryStore()` 与「存储不可用」时的退化落点。 */
export function createMemoryStore(initial: IotDeviceSnapshot = emptySnapshot()): IotDeviceStore {
  let current: IotDeviceSnapshot = initial
  return {
    load: () => current,
    save: (snapshot) => {
      current = snapshot
    }
  }
}

/**
 * `localStorage` 适配器：一行配置就能持久化，适合「先用起来」的场景。
 *
 * 存储空间只有几 MB，别把遥测数据塞进来 —— 这里只放产品/设备/分类这些配置。
 * 不可用（Node 环境、隐私模式禁用存储）时自动退回内存，不抛错：
 * 一个「不能持久化」的存储不该让整个页面打不开。
 *
 * `seed` 是**首次**运行的起点，不是覆盖：存储里已有数据时一律以存储为准，
 * 否则用户改完刷新一次就回去了。这一点和「用 `initial` 就该每次都是这份数据」
 * 是两件事，所以两个入口分开给：`seed` 走「首次兜底」，`createMemoryStore(initial)`
 * 才是「每次都是这份」。
 */
export function createBrowserStore(
  key = 'zjarlin.iot-device.snapshot',
  seed?: IotDeviceSnapshot
): IotDeviceStore {
  const memory = createMemoryStore(seed ?? emptySnapshot())
  const storage = (): Storage | undefined => {
    try {
      const candidate = globalThis.localStorage
      if (!candidate) return undefined
      // 隐私模式下 `setItem` 会抛，先探一次再决定用不用它。
      const probe = `${key}.probe`
      candidate.setItem(probe, '1')
      candidate.removeItem(probe)
      return candidate
    } catch {
      return undefined
    }
  }
  return {
    load: () => {
      const target = storage()
      if (!target) return memory.load()
      const raw = target.getItem(key)
      // 没有存量时才用种子：种子是「第一次打开看到的样子」。
      if (!raw) return seed ? { ...emptySnapshot(), ...seed } : undefined
      try {
        return JSON.parse(raw) as IotDeviceSnapshot
      } catch {
        // 旧版本数据坏了不该让页面进不去：丢弃它，从种子（或空快照）重新开始。
        target.removeItem(key)
        return seed ? { ...emptySnapshot(), ...seed } : undefined
      }
    },
    save: (snapshot) => {
      const target = storage()
      if (!target) return memory.save(snapshot)
      target.setItem(key, JSON.stringify(snapshot))
    }
  }
}

/** 分类记录 → 树。空 `children` 不写：调用方据此把叶子当成「没有子节点」。 */
export function buildCategoryTree(rows: CategoryRecord[], keyword?: string): TreeNode[] {
  const text = String(keyword ?? '').trim().toLowerCase()
  const byParent = new Map<string, CategoryRecord[]>()
  for (const row of rows) {
    const parent = row.parentId === undefined || row.parentId === null ? '' : String(row.parentId)
    const bucket = byParent.get(parent) ?? []
    bucket.push(row)
    byParent.set(parent, bucket)
  }
  const sortRows = (entries: CategoryRecord[]): CategoryRecord[] =>
    [...entries].sort((left, right) => {
      const leftSort = Number(left.sort ?? 0)
      const rightSort = Number(right.sort ?? 0)
      if (leftSort !== rightSort) return leftSort - rightSort
      return String(left.name ?? '').localeCompare(String(right.name ?? ''), 'zh-CN')
    })
  const attach = (parentId: string): CategoryRecord[] =>
    sortRows(byParent.get(parentId) ?? []).map((row) => {
      const children = attach(String(row.id))
      return children.length ? { ...row, children } : { ...row }
    })
  const tree = attach('')
  if (!text) return tree as TreeNode[]
  // 关键词命中节点时连它的子节点一起保留：筛的是「这条分支」，不是「这个名字」。
  const filter = (nodes: CategoryRecord[]): CategoryRecord[] =>
    nodes.flatMap((node) => {
      const children = filter((node.children ?? []) as CategoryRecord[])
      const hit = String(node.name ?? '').toLowerCase().includes(text)
      if (!hit && !children.length) return []
      return [{ ...node, ...(children.length ? { children } : {}) }]
    })
  return filter(tree) as TreeNode[]
}

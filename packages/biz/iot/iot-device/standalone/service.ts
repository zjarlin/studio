import type {
  EntityId,
  EntityInput,
  EntityRecord,
  IotDeviceAssemblyView,
  IotDeviceProductAssignment,
  IotDeviceService,
  PageResult,
  TreeMoveInput,
  TreeParentInput,
  TreeNode,
} from "../shared/index.ts";
import {
  buildCategoryTree,
  emptySnapshot,
  type CategoryRecord,
  type IotDeviceSnapshot,
  type IotDeviceStore,
} from "./store.ts";

/** 集合名：产品 / 设备 / 两种分类共用同一套增删改查实现。 */
type CollectionKind =
  "products" | "devices" | "productCategories" | "deviceCategories";

/** 页面没给 `pageSize` 时的兜底：与宿主 `BaseController` 的默认页大小一致。 */
const DEFAULT_PAGE_SIZE = 10;

const text = (value: unknown): string =>
  value === undefined || value === null ? "" : String(value);

/** 编号比较一律按字符串：后端 `Long` 在 JSON 里是字符串，前端也可能传数字。 */
const sameId = (left: unknown, right: unknown): boolean => {
  const value = text(left);
  return value !== "" && value === text(right);
};

/** 分类行 → 读接口的分类视图：只透出真实分类端点会返回的五个键。 */
function categoryViewOf(row: EntityRecord): EntityRecord {
  return {
    id: row.id,
    ...(row.name === undefined ? {} : { name: row.name }),
    ...(row.namespace === undefined ? {} : { namespace: row.namespace }),
    ...(row.nodeType === undefined ? {} : { nodeType: row.nodeType }),
    ...(row.sort === undefined ? {} : { sort: row.sort }),
  };
}

/**
 * 产品去关联版：设备详情里的 `product` 不带 `categoryId` / `deviceCount` /
 * `devices` / `allProtocols` / `category` 五个键（与后端 `DeviceProductView` 一致）。
 * 四个关联 id 数组恒出空数组，保证消费方不必先判空。
 */
function deviceProductViewOf(product: EntityRecord): EntityRecord {
  const view = { ...product };
  delete view.categoryId;
  delete view.deviceCount;
  delete view.devices;
  delete view.allProtocols;
  delete view.category;
  return {
    ...view,
    thingModels: Array.isArray(view.thingModels) ? view.thingModels : [],
    protocols: Array.isArray(view.protocols) ? view.protocols : [],
    protocolId: view.protocolId ?? null,
    thingModelIds: Array.isArray(view.thingModelIds) ? view.thingModelIds : [],
    protocolIds: Array.isArray(view.protocolIds) ? view.protocolIds : [],
  };
}

const keywordOf = (value: unknown): string => text(value).trim().toLowerCase();

/**
 * 行是否命中某个分类。
 *
 * 产品用 `categoryId`（单个）也可能用 `categoryIds`；设备用 `categoryIds`（多个）。
 * 两种形态都在 `asset-tree.mjs` 里被读，本地实现必须给出同一套语义，
 * 否则「按分类筛选」在独立形态下静默返回全表。
 */
function hasCategory(row: EntityRecord, categoryId: unknown): boolean {
  if (sameId(row.categoryId, categoryId)) return true;
  const values = row.categoryIds;
  return (
    Array.isArray(values) && values.some((value) => sameId(value, categoryId))
  );
}

/** 简单等值 / 子串匹配：`list-by-condition` 在本地只有这两种语义。 */
function matchesCondition(row: EntityRecord, data: EntityInput): boolean {
  return Object.entries(data).every(([key, value]) => {
    if (value === undefined || value === null || value === "") return true;
    if (key === "categoryId") return hasCategory(row, value);
    const actual = row[key];
    if (typeof value === "string" && typeof actual === "string") {
      return actual.toLowerCase().includes(value.toLowerCase());
    }
    if (Array.isArray(value)) {
      if (Array.isArray(actual))
        return value.some((item) =>
          actual.some((entry) => sameId(entry, item)),
        );
      return value.some((item) => sameId(actual, item));
    }
    return sameId(actual, value) || text(actual) === text(value);
  });
}

/** 分页参数的公共部分：页码从 1 起，页大小缺失时用默认值。 */
function pageWindow(params: Record<string, unknown>): {
  pageNo: number;
  pageSize: number;
  start: number;
} {
  const pageNo = Math.max(1, Number(params.pageNo) || 1);
  const pageSize = Math.max(1, Number(params.pageSize) || DEFAULT_PAGE_SIZE);
  return { pageNo, pageSize, start: (pageNo - 1) * pageSize };
}

/** 分页参数之外的键才是筛选条件：`pageNo` / `pageSize` 不能当成等值匹配。 */
function filtersOf(params: Record<string, unknown>): EntityInput {
  const { pageNo: _pageNo, pageSize: _pageSize, ...rest } = params;
  return rest;
}

function paginate(
  rows: EntityRecord[],
  params: Record<string, unknown>,
): PageResult {
  const { pageSize, start } = pageWindow(params);
  return { list: rows.slice(start, start + pageSize), total: rows.length };
}

/**
 * 无后端的产品与设备实现。
 *
 * 这是「引入 npm 包、给个存储就能跑」的那条路：页面、契约、校验规则全都复用宿主那份，
 * 只有数据的落点不同 —— 后端接口换成一份快照（`IotDeviceSnapshot`），
 * 由消费方通过 `IotDeviceStore` 决定存在哪。
 *
 * 刻意**不**假装自己有后端能力：
 *   * 没有租户、权限、审计字段，那些是后端的事；
 *   * `getIotDeviceAssembly` 固定返回空 revision —— 装配（协议与点位）由宿主的装配服务提供，
 *     它没有被装进来时这里也不该编一个假版本号出来；
 *   * `applyIotDeviceProduct` 直接改设备的 `productId`：没有装配层时的等价语义，
 *     设备的归属就是它自己的一个字段；
 *   * 单条记录取不到时返回只有 `id` 的空记录（不是抛错）：页面照后端语义渲染一张空白表单，
 *     而不是把异常甩给点击事件，让对话框卡在半开状态。
 *
 * 加载时机：`load()` 是异步的，而页面首次渲染不等它。所以每个读方法都先 `ensureLoaded()`，
 * 而不是指望调用方记得在挂载前 await —— 少写一次 await 就永远看到空列表，
 * 这种失败看起来像「数据没存进去」。
 *
 * 并发：所有写操作先改内存快照再 `await save()`。同一个页面的操作是串行的（表单提交、
 * 删除确认），没有加锁；真要并发写同一份快照，那是消费方的存储适配器该保证的原子性。
 */
export class LocalIotDeviceService implements IotDeviceService {
  private snapshot: IotDeviceSnapshot = emptySnapshot();
  private loaded = false;
  private loading: Promise<void> | undefined;

  constructor(private readonly store: IotDeviceStore) {}

  /** 从存储读出快照；重复调用会丢弃未保存的修改，正常路径只由 `ensureLoaded` 触发一次。 */
  async load(): Promise<void> {
    this.loading = undefined;
    this.loaded = false;
    await this.ensureLoaded();
  }

  /** 幂等加载：并发的首批读操作只读一次存储。 */
  private ensureLoaded(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const stored = await this.store.load();
      this.snapshot = stored
        ? { ...emptySnapshot(), ...stored }
        : emptySnapshot();
      this.loaded = true;
      this.loading = undefined;
    })();
    return this.loading;
  }

  private async persist(): Promise<void> {
    await this.store.save(this.snapshot);
  }

  private nextId(): string {
    const id = String(this.snapshot.sequence);
    this.snapshot.sequence += 1;
    return id;
  }

  private collection(kind: CollectionKind): EntityRecord[] {
    return this.snapshot[kind] as EntityRecord[];
  }

  private find(kind: CollectionKind, id: EntityId): EntityRecord | undefined {
    return this.collection(kind).find((row) => sameId(row.id, id));
  }

  private async create(
    kind: CollectionKind,
    data: EntityInput,
  ): Promise<EntityRecord> {
    const row: EntityRecord = {
      ...data,
      id: this.nextId(),
      createTime: new Date().toISOString(),
    };
    this.collection(kind).push(row);
    await this.persist();
    return row;
  }

  private async update(
    kind: CollectionKind,
    data: EntityInput,
  ): Promise<number> {
    const target = this.find(kind, data.id as EntityId);
    if (!target) return 0;
    Object.assign(target, data, { updateTime: new Date().toISOString() });
    await this.persist();
    return 1;
  }

  private async upsert(
    kind: CollectionKind,
    data: EntityInput,
  ): Promise<EntityRecord> {
    const existing =
      data.id === undefined ? undefined : this.find(kind, data.id as EntityId);
    if (!existing) return this.create(kind, data);
    await this.update(kind, data);
    return existing;
  }

  private async remove(kind: CollectionKind, id: EntityId): Promise<boolean> {
    const rows = this.collection(kind);
    const index = rows.findIndex((row) => sameId(row.id, id));
    if (index < 0) return false;
    rows.splice(index, 1);
    await this.persist();
    return true;
  }

  private async removeMany(
    kind: CollectionKind,
    ids: EntityId[],
  ): Promise<boolean> {
    const rows = this.collection(kind);
    const kept = rows.filter((row) => !ids.some((id) => sameId(row.id, id)));
    rows.splice(0, rows.length, ...kept);
    await this.persist();
    return true;
  }

  private tree(
    kind: "productCategories" | "deviceCategories",
    params?: { keyword?: string },
  ): TreeNode[] {
    return buildCategoryTree(
      this.snapshot[kind] as CategoryRecord[],
      params?.keyword,
    );
  }

  /**
   * 拖拽改变上级。
   *
   * 只接受 `inner`：分类是纯层级，拖到节点之间（before/after）没有语义 ——
   * 那会让人以为能排序，而排序其实是 `sort` 字段的事。接口保留三种取值是为了与后端契约一致，
   * 这里明确拒绝另外两种，而不是静默按 inner 处理。
   */
  private async move(
    kind: "productCategories" | "deviceCategories",
    input: TreeMoveInput,
  ): Promise<boolean> {
    if (input.dropType !== "inner") {
      throw new Error(
        "分类只支持拖入某个节点内部作为下级，不支持插入到同级之间",
      );
    }
    const source = this.find(kind, input.sourceId);
    const target = this.find(kind, input.targetId);
    if (!source || !target) return false;
    // 不能把节点挂到自己的子树下面：否则整棵子树从树上消失（成为环，谁也到不了）。
    if (this.isDescendant(kind, input.targetId, input.sourceId)) {
      throw new Error("不能把分类移动到它自己的下级里");
    }
    (source as CategoryRecord).parentId = target.id;
    await this.persist();
    return true;
  }

  private isDescendant(
    kind: "productCategories" | "deviceCategories",
    candidateId: EntityId,
    ancestorId: EntityId,
  ): boolean {
    const rows = this.snapshot[kind] as CategoryRecord[];
    const guard = new Set<string>();
    let current: EntityId | null | undefined = candidateId;
    while (current !== undefined && current !== null && text(current) !== "") {
      const key = text(current);
      if (guard.has(key)) return false;
      guard.add(key);
      const row = rows.find((entry) => sameId(entry.id, current));
      if (!row) return false;
      const parentId = row.parentId;
      if (
        parentId !== undefined &&
        parentId !== null &&
        text(parentId) !== ""
      ) {
        if (sameId(parentId, ancestorId)) return true;
      }
      current = parentId;
    }
    return false;
  }

  private async changeParent(
    kind: "productCategories" | "deviceCategories",
    input: TreeParentInput,
  ): Promise<boolean> {
    const node = this.find(kind, input.nodeId);
    if (!node) return false;
    const parentId = input.parentId ?? null;
    if (parentId !== null && sameId(parentId, input.nodeId)) {
      throw new Error("上级分类不能是自己");
    }
    if (parentId !== null && this.isDescendant(kind, parentId, input.nodeId)) {
      throw new Error("不能把分类挂到它自己的下级里");
    }
    (node as CategoryRecord).parentId = parentId;
    await this.persist();
    return true;
  }

  /**
   * 产品树上的数量徽标与副行统计。
   *
   * 后端把 `deviceCount` 与 `devices[]` 都按同一组设备算在行上，本地也必须同源：
   * 只改 `deviceCount` 而保留快照里那份 `devices` 副本，删掉设备后产品行会继续显示
   * 已不存在的设备，在线数也就跟着错。
   */
  private withDeviceCount(rows: EntityRecord[]): EntityRecord[] {
    return rows.map((row) => this.productView(row));
  }

  /**
   * 产品行 → 读接口响应。
   *
   * 与后端 `decorateProducts` 同口径补上 `category` 与 `deviceCount`：
   * 宿主表单的只读摘要按 `product.category.name` / `product.deviceCount` 取值，
   * 快照里只存 `categoryId` 时这两格会永远显示 `-`（独立形态下看起来像关系丢了）。
   * 分类不存在时按后端的 `@IdView` 语义回 `null`，而不是把悬空 id 原样透出。
   */
  private productView(row: EntityRecord): EntityRecord {
    const devices = this.snapshot.devices.filter((device) =>
      sameId(device.productId, row.id),
    );
    const category = this.find("productCategories", row.categoryId);
    return {
      ...row,
      categoryId: category === undefined ? null : category.id,
      ...(category === undefined ? {} : { category: categoryViewOf(category) }),
      devices,
      deviceCount: devices.length,
    };
  }

  /**
   * 设备行 → 读接口响应。
   *
   * 后端 `decorateDevices` 会补三段关系：`categories`（对象数组，与 `categoryIds` 成对）、
   * `product`（产品的去关联版）、`productId`（取关联对象的 id）。快照只存 `productId`
   * 与 `categoryIds`，所以这里按 id 回填；目标行不存在时同样按 `@IdView` 回 `null` / 空数组。
   */
  private deviceView(row: EntityRecord): EntityRecord {
    const categoryIds = Array.isArray(row.categoryIds) ? row.categoryIds : [];
    const categories = categoryIds
      .map((id) => this.find("deviceCategories", id))
      .filter((category): category is EntityRecord => category !== undefined)
      .map((category) => categoryViewOf(category));
    const product = this.find("products", row.productId);
    return {
      ...row,
      categories,
      categoryIds: categories.map((category) => category.id),
      productId: product === undefined ? null : product.id,
      ...(product === undefined
        ? {}
        : { product: deviceProductViewOf(product) }),
    };
  }

  /**
   * 产品列表的筛选语义。
   *
   * 页面把「关键词」放在 `name`，分类走 `categoryId`；`asset-tree.mjs` 里产品树是前端筛的，
   * 所以这里只需覆盖这两个键，其余键按等值处理。
   */
  private productRows(params: Record<string, unknown>): EntityRecord[] {
    const keyword = keywordOf(
      params.name ?? params.productName ?? params.keyword,
    );
    return this.withDeviceCount(
      this.snapshot.products.filter((row) => {
        if (!matchesCondition(row, { categoryId: params.categoryId }))
          return false;
        if (!keyword) return true;
        return keywordOf(row.name).includes(keyword);
      }),
    );
  }

  /**
   * 设备列表的筛选语义。
   *
   * 四个键来自 `asset-tree.mjs` 的 `deviceQuery()`：`productId`（右栏唯一上下文）、
   * `deviceName`（关键词）、`categoryId`（筛选）、`deviceStatus`（连接状态筛选）。
   * 注意关键词的键名是 `deviceName`，而行的字段是 `name` —— 直接按等值比较会让
   * 「搜索设备名称」永远返回空表。
   *
   * `deviceStatus` 必须大小写原样比较：真库里 `ONLINE` 与历史值 `online` / `on`
   * 是不同字符串，前端下拉只列四个枚举名，本地实现不能顺手归一，否则独立形态
   * 与后端的筛选口径会对不上。
   *
   * `status` 仍按既有语义处理启用状态，供 `list-by-condition` 这类入口使用；
   * 它与 `deviceStatus` 是两个不同的问题。
   */
  private deviceRows(params: Record<string, unknown>): EntityRecord[] {
    const keyword = keywordOf(
      params.deviceName ?? params.name ?? params.keyword,
    );
    return this.snapshot.devices.filter((row) => {
      if (
        params.productId !== undefined &&
        params.productId !== null &&
        text(params.productId) !== ""
      ) {
        if (!sameId(row.productId, params.productId)) return false;
      }
      if (
        params.categoryId !== undefined &&
        params.categoryId !== null &&
        text(params.categoryId) !== ""
      ) {
        if (!hasCategory(row, params.categoryId)) return false;
      }
      if (
        params.status !== undefined &&
        params.status !== null &&
        text(params.status) !== ""
      ) {
        if (text(row.status) !== text(params.status)) return false;
      }
      if (
        params.deviceStatus !== undefined &&
        params.deviceStatus !== null &&
        text(params.deviceStatus) !== ""
      ) {
        if (text(row.deviceStatus) !== text(params.deviceStatus)) return false;
      }
      if (!keyword) return true;
      return keywordOf(row.name).includes(keyword);
    });
  }

  async getIotProductPage(
    params: Record<string, unknown>,
  ): Promise<PageResult> {
    await this.ensureLoaded();
    return paginate(this.productRows(params), params);
  }
  async getIotProduct(id: EntityId): Promise<EntityRecord> {
    await this.ensureLoaded();
    const row = this.find("products", id);
    return row === undefined ? { id } : this.productView(row);
  }
  async getIotProductSimpleList(
    params?: Record<string, unknown>,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.productRows(params ?? {});
  }
  async listIotProductByCondition(data?: EntityInput): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.productRows(data ?? {});
  }
  async createIotProduct(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.create("products", data);
  }
  async upsertIotProduct(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.upsert("products", data);
  }
  async updateIotProduct(data: EntityInput): Promise<number> {
    await this.ensureLoaded();
    return this.update("products", data);
  }
  async deleteIotProduct(id: EntityId): Promise<boolean> {
    await this.ensureLoaded();
    return this.remove("products", id);
  }
  async deleteIotProductList(ids: EntityId[]): Promise<boolean> {
    await this.ensureLoaded();
    return this.removeMany("products", ids);
  }

  async getIotDevicePage(params: Record<string, unknown>): Promise<PageResult> {
    await this.ensureLoaded();
    return paginate(
      this.deviceRows(params).map((row) => this.deviceView(row)),
      params,
    );
  }
  async getIotDevice(id: EntityId): Promise<EntityRecord> {
    await this.ensureLoaded();
    const row = this.find("devices", id);
    return row === undefined ? { id } : this.deviceView(row);
  }
  async getIotDeviceSimpleList(
    params?: Record<string, unknown>,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.deviceRows(params ?? {}).map((row) => this.deviceView(row));
  }
  async listIotDeviceByCondition(data?: EntityInput): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.deviceRows(data ?? {}).map((row) => this.deviceView(row));
  }
  async createIotDevice(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.create("devices", data);
  }
  async upsertIotDevice(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.upsert("devices", data);
  }
  async updateIotDevice(data: EntityInput): Promise<number> {
    await this.ensureLoaded();
    return this.update("devices", data);
  }
  async deleteIotDevice(id: EntityId): Promise<boolean> {
    await this.ensureLoaded();
    return this.remove("devices", id);
  }
  async deleteIotDeviceList(ids: EntityId[]): Promise<boolean> {
    await this.ensureLoaded();
    return this.removeMany("devices", ids);
  }

  async getIotProductCategoryPage(
    params: Record<string, unknown>,
  ): Promise<PageResult> {
    await this.ensureLoaded();
    const filters = filtersOf(params);
    return paginate(
      this.snapshot.productCategories.filter((row) =>
        matchesCondition(row, filters),
      ),
      params,
    );
  }
  async getIotProductCategory(id: EntityId): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.find("productCategories", id) ?? { id };
  }
  async getIotProductCategorySimpleList(
    params?: Record<string, unknown>,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.productCategories.filter((row) =>
      matchesCondition(row, params ?? {}),
    );
  }
  async listIotProductCategoryByCondition(
    data?: EntityInput,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.productCategories.filter((row) =>
      matchesCondition(row, data ?? {}),
    );
  }
  async createIotProductCategory(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.create("productCategories", data);
  }
  async upsertIotProductCategory(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.upsert("productCategories", data);
  }
  async updateIotProductCategory(data: EntityInput): Promise<number> {
    await this.ensureLoaded();
    return this.update("productCategories", data);
  }
  async deleteIotProductCategory(id: EntityId): Promise<boolean> {
    await this.ensureLoaded();
    return this.remove("productCategories", id);
  }
  async deleteIotProductCategoryList(ids: EntityId[]): Promise<boolean> {
    await this.ensureLoaded();
    return this.removeMany("productCategories", ids);
  }
  async getIotProductCategoryTree(params?: {
    keyword?: string;
  }): Promise<TreeNode[]> {
    await this.ensureLoaded();
    return this.tree("productCategories", params);
  }
  async moveIotProductCategory(data: TreeMoveInput): Promise<boolean> {
    await this.ensureLoaded();
    return this.move("productCategories", data);
  }
  async changeParentIotProductCategory(
    data: TreeParentInput,
  ): Promise<boolean> {
    await this.ensureLoaded();
    return this.changeParent("productCategories", data);
  }

  async getIotDeviceCategoryPage(
    params: Record<string, unknown>,
  ): Promise<PageResult> {
    await this.ensureLoaded();
    const filters = filtersOf(params);
    return paginate(
      this.snapshot.deviceCategories.filter((row) =>
        matchesCondition(row, filters),
      ),
      params,
    );
  }
  async getIotDeviceCategory(id: EntityId): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.find("deviceCategories", id) ?? { id };
  }
  async getIotDeviceCategorySimpleList(
    params?: Record<string, unknown>,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.deviceCategories.filter((row) =>
      matchesCondition(row, params ?? {}),
    );
  }
  async listIotDeviceCategoryByCondition(
    data?: EntityInput,
  ): Promise<EntityRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.deviceCategories.filter((row) =>
      matchesCondition(row, data ?? {}),
    );
  }
  async createIotDeviceCategory(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.create("deviceCategories", data);
  }
  async upsertIotDeviceCategory(data: EntityInput): Promise<EntityRecord> {
    await this.ensureLoaded();
    return this.upsert("deviceCategories", data);
  }
  async updateIotDeviceCategory(data: EntityInput): Promise<number> {
    await this.ensureLoaded();
    return this.update("deviceCategories", data);
  }
  async deleteIotDeviceCategory(id: EntityId): Promise<boolean> {
    await this.ensureLoaded();
    return this.remove("deviceCategories", id);
  }
  async deleteIotDeviceCategoryList(ids: EntityId[]): Promise<boolean> {
    await this.ensureLoaded();
    return this.removeMany("deviceCategories", ids);
  }
  async getIotDeviceCategoryTree(params?: {
    keyword?: string;
  }): Promise<TreeNode[]> {
    await this.ensureLoaded();
    return this.tree("deviceCategories", params);
  }
  async moveIotDeviceCategory(data: TreeMoveInput): Promise<boolean> {
    await this.ensureLoaded();
    return this.move("deviceCategories", data);
  }
  async changeParentIotDeviceCategory(data: TreeParentInput): Promise<boolean> {
    await this.ensureLoaded();
    return this.changeParent("deviceCategories", data);
  }

  /**
   * 装配视图：没有装配包时不存在「修订号」。
   *
   * 不返回 `'0'` 或随机串：`applyIotDeviceProduct` 会带 `expectedRevision` 回来，
   * 编一个值就等于假装做过版本校验。空串表示「这一层没有装配信息，别做乐观锁」。
   */
  async getIotDeviceAssembly(_id: EntityId): Promise<IotDeviceAssemblyView> {
    await this.ensureLoaded();
    return { revision: "" };
  }

  async applyIotDeviceProduct(
    data: IotDeviceProductAssignment,
  ): Promise<unknown> {
    await this.ensureLoaded();
    const device = this.find("devices", data.deviceId);
    if (!device) throw new Error("设备不存在");
    device.productId = data.productId;
    await this.persist();
    return true;
  }
}

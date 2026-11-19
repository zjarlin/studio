import { afterEach, describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import {
  FoundationService,
  type ConfigView,
  type DictDataAuditedView,
  type DictDataView,
  type DictTypeAuditedView,
  type DictTypeView,
  type FoundationDbConnection,
  type FoundationDbQueryResult,
  type FoundationDbSession,
} from '../backend/index.ts'
import {
  insertConfig,
  insertDictData,
  insertDictType,
  openSqlite,
} from './support/database.ts'

/**
 * 服务层在**真 sql.js 库**上跑。
 *
 * 断言的口径来自 182 上对 JVM 生产容器的逐条实测（记录在
 * `docs/features/ts-backend-migration/migration-ledger.md` 的「2026-11-24」节）：
 * 键集合、`total` 是字符串、`pageSize=0/-1` 的全量语义、`pageNo<1` 的空页、
 * `%`/`_` 不转义、`keyword` 搜三列、`dict-type/page` 的 `id DESC` 等。
 * 夹具里的行数与取值按真库的形状摆（19 位雪花 id、空的 `enum_output_package`、
 * `updater` 有值时 `updaterId` 同值、无值时两者都缺 / null）。
 */

const opened: DbConnection[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.close()
  }
})

async function fresh(): Promise<{ readonly db: DbConnection; readonly service: FoundationService }> {
  const db = await openSqlite()
  opened.push(db)
  return { db, service: new FoundationService(db) }
}

/** 真库形状的字典数据夹具：三条 `system_menu_type`（同 sort）、一条带 note 的。 */
async function seedDictData(db: DbConnection): Promise<void> {
  await insertDictData(db, {
    id: 29, dictType: 'system_menu_type', label: '目录', value: '1', sort: 1,
    colorType: '', cssClass: '', remark: '目录', updater: 1, creator: 1,
  })
  await insertDictData(db, {
    id: 30, dictType: 'system_menu_type', label: '页面', value: '2', sort: 2,
    colorType: '', cssClass: '', remark: '菜单', updater: null, creator: 1,
  })
  await insertDictData(db, {
    id: 31, dictType: 'system_menu_type', label: '按钮', value: '3', sort: 3,
    colorType: '', cssClass: '', remark: '按钮', updater: null, creator: 1,
  })
  await insertDictData(db, {
    // 大数主键写成**字符串**：number 字面量在进入 SQL 之前就会被 JS 舍入。
    id: '2080523674778288135', dictType: 'node_type', label: '产品分类',
    value: 'PRODUCT_CATEGORY', sort: 20, status: 0, colorType: 'info',
    cssClass: '', remark: null, updater: null, creator: null,
  })
  await insertDictData(db, {
    id: '2080523674778288136', dictType: 'node_type', label: '产品',
    value: 'PRODUCT', sort: 30, status: 0, colorType: 'success',
    cssClass: '', remark: null, updater: null, creator: null,
  })
  // 逻辑删除的行：任何读路径都不该出现它（Jimmer 的 @LogicalDeleted 自动过滤）。
  await insertDictData(db, {
    id: 900, dictType: 'system_menu_type', label: '已删除', value: '9', sort: 9,
    deleted: 1,
  })
}

async function seedDictType(db: DbConnection): Promise<void> {
  await insertDictType(db, {
    id: 11, type: 'system_menu_type', name: '菜单类型', status: 1,
    remark: '菜单类型', ownerPackage: null, updater: 1, creator: 1,
  })
  await insertDictType(db, {
    id: '2080500291277635588', type: 'node_type', name: '节点类型', status: 0,
    remark: '关系图节点类型；树是关系图的受限形态', ownerPackage: null,
  })
  await insertDictType(db, {
    id: 9400002, type: 'iot_device_work_status', name: '设备工作状态', status: 1,
    remark: 'IoT 模块枚举', ownerPackage: 'cn.iocoder.yudao.module.iot.device.enums',
    enumOutputMode: 'source', enumTargetModule: ':lib:biz:iot:model',
  })
  await insertDictType(db, {
    id: 9900001, type: 'app_web_socket_event', name: 'WebSocket 事件编码', status: 1,
    remark: 'topic 编码', ownerPackage: 'site.addzero.websocket',
    enumOutputMode: 'source', enumTargetModule: ':lib:crud-base',
  })
  await insertDictType(db, {
    id: 900, type: 'gone', name: '已删除类型', status: 1, deleted: 1,
  })
}

async function seedConfig(db: DbConnection): Promise<void> {
  await insertConfig(db, {
    id: 2, category: 'biz', key: 'system.user.init-password', name: '用户管理-账号初始密码',
    value: '123456', type: 1, visible: false, remark: '初始化密码 123456',
  })
  await insertConfig(db, {
    id: 7, category: 'url', key: 'url.druid', name: 'MySQL 监控的地址',
    value: 'http://localhost:8080/druid', type: 2, visible: true, remark: '',
  })
  await insertConfig(db, {
    id: '2120913414637051904', category: '测试', key: 'test2', name: '测试2',
    value: '阿达西', type: 2, visible: true, remark: '',
  })
}

function keysOf(value: object): string[] {
  return Object.keys(value)
}

describe('字典数据读取', () => {
  test('simple-list 不带排序、不带 deleted 与审计字段，19 位 id 保持字符串', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const rows = await service.dictDataSimpleList()
    // 顺序 = 表的物理顺序（主键顺序），**不是** `sort` 也不是 `id` 排序。
    expect(rows.map((row) => row.id)).toEqual(['29', '30', '31', '2080523674778288135', '2080523674778288136'])
    expect(keysOf(rows[0] as DictDataView)).toEqual([
      'id', 'createTime', 'updateTime', 'colorType', 'cssClass', 'dictType', 'label', 'remark', 'sort', 'status', 'value',
    ])
    // `remark` 为 NULL 的行整套省略这个键（Jackson 不写 null）。
    expect(keysOf(rows[3] as DictDataView)).not.toContain('remark')
    // `sort` 是 number（列是 Int），id 是字符串（列是 Long → ToStringSerializer）。
    expect(typeof (rows[0] as DictDataView).sort).toBe('number')
    expect(typeof (rows[0] as DictDataView).id).toBe('string')
    // 逻辑删除行不出现。
    expect(rows.some((row) => row.id === '900')).toBe(false)
  })

  test('type 过滤走精确等于 + sort,id 升序，并带整行字段', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const rows = await service.dictDataByType('system_menu_type')
    expect(rows.map((row) => row.id)).toEqual(['29', '30', '31'])
    expect(keysOf(rows[0] as DictDataAuditedView)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted',
      'colorType', 'cssClass', 'dictType', 'label', 'remark', 'sort', 'status', 'value',
      'updaterId', 'creatorId',
    ])
    // 关联未加载 → `updater` 缺键，但 `updaterId` **总是**在且为 null。
    expect(keysOf(rows[1] as DictDataAuditedView)).not.toContain('updater')
    expect((rows[1] as DictDataAuditedView).updaterId).toBeNull()
    expect((rows[0] as DictDataAuditedView).updaterId).toBe('1')

    // 空串 / 空白都不报错，回空数组（`?type=` 与 `?type=%20` 实测都是 200 []）。
    expect(await service.dictDataByType('')).toEqual([])
    expect(await service.dictDataByType('   ')).toEqual([])
    // 大小写敏感：`NODE_TYPE` 实测 200 []。
    expect(await service.dictDataByType('NODE_TYPE')).toEqual([])
  })

  test('get 命中、未命中与逻辑删除行', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const row = await service.dictDataGet('29')
    expect(row?.label).toBe('目录')
    expect(keysOf(row as DictDataView)).not.toContain('deleted')

    expect(await service.dictDataGet('0')).toBeNull()
    expect(await service.dictDataGet('-1')).toBeNull()
    // `?id=9223372036854775807` 实测 200 `data: null`（合法 bigint，查不到）。
    expect(await service.dictDataGet('9223372036854775807')).toBeNull()
    // 逻辑删除的行查不到。
    expect(await service.dictDataGet('900')).toBeNull()
    // 19 位 id 用字符串查得回 —— 这条是 `CAST(... AS TEXT)` 的直接证据。
    expect((await service.dictDataGet('2080523674778288136'))?.label).toBe('产品')
  })

  test('page 的 total 是字符串，排序是 sort ASC, id ASC', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const page = await service.dictDataPage({
      pageNo: 1, pageSize: 3, keyword: null, status: null, dictType: null,
    })
    expect(page.total).toBe('5')
    expect(typeof page.total).toBe('string')
    expect(page.list.map((row) => row.id)).toEqual(['29', '30', '31'])

    const second = await service.dictDataPage({
      pageNo: 2, pageSize: 3, keyword: null, status: null, dictType: null,
    })
    expect(second.total).toBe('5')
    expect(second.list.map((row) => row.id)).toEqual(['2080523674778288135', '2080523674778288136'])
  })

  test('pageSize=0 与 -1 都回全量，pageNo<1 回空页且 total 为 "0"', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    for (const pageSize of [0, -1]) {
      for (const pageNo of [1, 2, 3]) {
        const page = await service.dictDataPage({ pageNo, pageSize, keyword: null, status: null, dictType: null })
        expect(page.list.length).toBe(5)
        expect(page.total).toBe('5')
      }
    }
    for (const pageNo of [0, -1, -3]) {
      const page = await service.dictDataPage({ pageNo, pageSize: 2, keyword: null, status: null, dictType: null })
      expect(page.list).toEqual([])
      expect(page.total).toBe('0')
    }
    // `pageNo<1` 与 `pageSize=0` 同时出现时后者优先（真库实测 `pageNo=0&pageSize=-1`
    // 回 831 行全量，不是空页）。
    const both = await service.dictDataPage({ pageNo: 0, pageSize: -1, keyword: null, status: null, dictType: null })
    expect(both.list.length).toBe(5)
  })

  test('pageSize<-1 是 400 分页范围非法（有意偏离 Kotlin 的 500）', async () => {
    const { service } = await fresh()
    for (const pageSize of [-2, -5]) {
      const error = await service
        .dictDataPage({ pageNo: 1, pageSize, keyword: null, status: null, dictType: null })
        .catch((caught: unknown) => caught)
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) {
        expect(error.status).toBe(400)
        expect(error.message).toBe('分页范围非法')
      }
    }
  })

  test('keyword 搜 label/value/dictType 三列，大小写不敏感且不转义 % 与 _', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const byLabel = await service.dictDataPage({
      pageNo: 1, pageSize: 10, keyword: '产品', status: null, dictType: null,
    })
    expect(byLabel.list.map((row) => row.id)).toEqual(['2080523674778288135', '2080523674778288136'])

    const byType = await service.dictDataPage({
      pageNo: 1, pageSize: 10, keyword: 'NODE_TYPE', status: null, dictType: null,
    })
    expect(byType.list.length).toBe(2)

    const byValue = await service.dictDataPage({
      pageNo: 1, pageSize: 10, keyword: 'product_category', status: null, dictType: null,
    })
    expect(byValue.list.map((row) => row.id)).toEqual(['2080523674778288135'])

    // `%` 与 `_` 是 LIKE 通配符，**不**转义：真库实测两者都回全部行。
    for (const keyword of ['%', '_']) {
      const all = await service.dictDataPage({
        pageNo: 1, pageSize: 10, keyword, status: null, dictType: null,
      })
      expect(all.list.length).toBe(5)
    }
  })

  test('status 精确匹配、dictType 精确匹配；空条件不参与过滤', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const enabled = await service.dictDataPage({
      pageNo: 1, pageSize: 10, keyword: null, status: 0, dictType: null,
    })
    expect(enabled.list.map((row) => row.id)).toEqual(['2080523674778288135', '2080523674778288136'])

    const byType = await service.dictDataPage({
      pageNo: 1, pageSize: 10, keyword: null, status: null, dictType: 'system_menu_type',
    })
    expect(byType.total).toBe('3')
  })

  test('list-by-condition：字符串模糊、整数精确、未知键忽略、空白等于不传', async () => {
    const { db, service } = await fresh()
    await seedDictData(db)

    const all = await service.dictDataListByCondition({})
    expect(all.length).toBe(5)
    expect(all.map((row) => row.id)).toEqual([
      '2080523674778288136', '2080523674778288135', '31', '30', '29',
    ])

    // 字符串属性走 ilike：`"目"` 命中 `目录`，不是精确等于。
    expect((await service.dictDataListByCondition({ label: '目' })).map((row) => row.id)).toEqual(['29'])
    expect((await service.dictDataListByCondition({ label: '录' })).map((row) => row.id)).toEqual(['29'])
    // 大小写不敏感：`OPENAI` 命中 `OpenAI`。
    expect((await service.dictDataListByCondition({ label: '产品' })).length).toBe(2)
    // `id` 是 Long，精确等于：`{"id":2}` 不能模糊命中 `29` / `2082…`。
    expect((await service.dictDataListByCondition({ id: 29 })).map((row) => row.id)).toEqual(['29'])
    // 整数与字符串两种写法都收（Jackson 的标量强制转换）。
    expect((await service.dictDataListByCondition({ status: '0' })).length).toBe(2)
    // 空白与空串等于「没提交」。
    expect((await service.dictDataListByCondition({ label: '' })).length).toBe(5)
    expect((await service.dictDataListByCondition({ label: '   ' })).length).toBe(5)
    // 未知键静默忽略（`FAIL_ON_UNKNOWN_PROPERTIES` 关闭）。
    expect((await service.dictDataListByCondition({ nope: 1 })).length).toBe(5)
    // `deleted` 不是查询条件（真库实测 `{"deleted":0}` 仍是全量）。
    expect((await service.dictDataListByCondition({ deleted: 0 })).length).toBe(5)
    // 关联字段是参数错误，不是 500。
    const error = await service.dictDataListByCondition({ creator: 1 }).catch((caught: unknown) => caught)
    expect(isPlatformError(error) && error.message).toBe('请求参数 creator 格式错误')
  })
})

describe('字典类型读取', () => {
  test('simple-list 按表顺序，无 deleted 与审计字段，enum_output_package 永不出现', async () => {
    const { db, service } = await fresh()
    await seedDictType(db)

    const rows = await service.dictTypeSimpleList()
    // 顺序 = 表的物理顺序（**没有 ORDER BY**）。sql.js 里 `INTEGER PRIMARY KEY` 就是
    // rowid，于是物理顺序恰好是 id 升序；换成 `ORDER BY id DESC` 会得到反向序列，
    // 这条断言能区分两者。真库（PostgreSQL）是插入顺序（ctid），两种引擎的
    // 「无排序」结果本来就不同 —— 前端不依赖它，这里也不假装它可移植。
    expect(rows.map((row) => row.id)).toEqual([
      '11', '9400002', '9900001', '2080500291277635588',
    ])
    expect(keysOf(rows[0] as DictTypeView)).toEqual([
      'id', 'createTime', 'updateTime', 'name', 'remark', 'status', 'type',
    ])
    // 有 `ownerPackage` / `enumOutputMode` / `enumTargetModule` 时按名出现。
    expect(keysOf(rows[2] as DictTypeView)).toContain('ownerPackage')
    expect(keysOf(rows[2] as DictTypeView)).toContain('enumOutputMode')
    expect(keysOf(rows[2] as DictTypeView)).toContain('enumTargetModule')
    // `enum_output_package` 列存在但从不进响应（Kotlin 的 fetcher 不含它）。
    expect(keysOf(rows[2] as DictTypeView)).not.toContain('enumOutputPackage')
    expect(rows.some((row) => row.id === '900')).toBe(false)
  })

  test('page 是 id DESC，total 是字符串，keyword 搜 name/type 两列', async () => {
    const { db, service } = await fresh()
    await seedDictType(db)

    const page = await service.dictTypePage({
      pageNo: 1, pageSize: 10, keyword: null, status: null, dictType: null,
    })
    expect(page.total).toBe('4')
    expect(page.list.map((row) => row.id)).toEqual([
      '2080500291277635588', '9900001', '9400002', '11',
    ])
    // 整行形状：`updaterId` / `creatorId` 总在，`updater` 只在有值时出现。
    const withUpdater = page.list.find((row) => row.id === '11') as DictTypeAuditedView
    expect(withUpdater.updater).toBe('1')
    expect(withUpdater.updaterId).toBe('1')
    const withoutUpdater = page.list.find((row) => row.id === '2080500291277635588') as DictTypeAuditedView
    expect(keysOf(withoutUpdater)).not.toContain('updater')
    expect(withoutUpdater.updaterId).toBeNull()

    expect((await service.dictTypePage({
      pageNo: 1, pageSize: 10, keyword: 'NODE', status: null, dictType: null,
    })).list.map((row) => row.id)).toEqual(['2080500291277635588'])
  })

  test('page 的 dictType 参数是模糊搜 type 列（同一个名字两种语义）', async () => {
    const { db, service } = await fresh()
    await seedDictType(db)

    // 模糊：`iot` 命中 `iot_device_work_status`。
    const fuzzy = await service.dictTypePage({
      pageNo: 1, pageSize: 10, keyword: null, status: null, dictType: 'iot',
    })
    expect(fuzzy.list.map((row) => row.id)).toEqual(['9400002'])
    // 而 `dict-data/page` 的 `dictType` 是精确等于 —— 见上一组用例。
  })

  test('jdbc2enum-options 的分组、去重与默认值', async () => {
    const { db, service } = await fresh()
    await seedDictType(db)

    const options = await service.dictJdbc2EnumOptions()
    expect(options.defaultOutputMode).toBe('source')
    // 所有行的 `enum_output_package` 都是 NULL → 回落到缺省包名。
    expect(options.outputPackages).toEqual([])
    expect(options.defaultOutputPackage).toBe('site.addzero.generated')
    expect(options.ownerPackages).toEqual([
      'cn.iocoder.yudao.module.iot.device.enums', 'site.addzero.websocket',
    ])
    // 两个模块按 value 升序（`:lib:biz:iot:model` < `:lib:crud-base`）。
    expect(options.targetModules.map((module) => module.value)).toEqual([
      ':lib:biz:iot:model', ':lib:crud-base',
    ])
    expect(options.targetModules[0]).toEqual({
      value: ':lib:biz:iot:model',
      label: ':lib:biz:iot:model',
      ownerPackage: 'cn.iocoder.yudao.module.iot.device.enums',
      ownerPackages: ['cn.iocoder.yudao.module.iot.device.enums'],
      outputMode: 'source',
      outputPackage: 'site.addzero.generated',
    })
  })

  test('jdbc2enum-options 在有输出包名时把默认值跟着取字典序最小的那个', async () => {
    const { db, service } = await fresh()
    await insertDictType(db, {
      id: 1, type: 'a', name: 'A', ownerPackage: 'z.pkg', enumTargetModule: ':m:z',
      enumOutputMode: null, enumOutputPackage: 'z.output',
    })
    await insertDictType(db, {
      id: 2, type: 'b', name: 'B', ownerPackage: 'a.pkg', enumTargetModule: ':m:z',
      enumOutputMode: 'ref', enumOutputPackage: 'a.output',
    })
    const options = await service.dictJdbc2EnumOptions()
    expect(options.outputPackages).toEqual(['a.output', 'z.output'])
    expect(options.defaultOutputPackage).toBe('a.output')
    // 同一模块下取**第一行**（`type ASC` 后 id=1 的那行）的 ownerPackage 与输出设置。
    expect(options.targetModules[0]?.ownerPackage).toBe('z.pkg')
    expect(options.targetModules[0]?.ownerPackages).toEqual(['a.pkg', 'z.pkg'])
    expect(options.targetModules[0]?.outputMode).toBe('source')
    expect(options.targetModules[0]?.outputPackage).toBe('z.output')
  })

  test('get 命中与未命中', async () => {
    const { db, service } = await fresh()
    await seedDictType(db)

    const row = await service.dictTypeGet('9400002')
    expect(row?.name).toBe('设备工作状态')
    expect(keysOf(row as DictTypeView)).not.toContain('deleted')
    expect(await service.dictTypeGet('0')).toBeNull()
    expect(await service.dictTypeGet('900')).toBeNull()
  })
})

describe('系统参数读取', () => {
  test('page 是 id DESC、total 是字符串、18 位 id 保持字符串', async () => {
    const { db, service } = await fresh()
    await seedConfig(db)

    const page = await service.configPage({ pageNo: 1, pageSize: 10 }, {})
    expect(page.total).toBe('3')
    expect(page.list.map((row) => row.id)).toEqual([
      '2120913414637051904', '7', '2',
    ])
    expect(keysOf(page.list[0] as ConfigView)).toEqual([
      'id', 'createTime', 'updateTime', 'category', 'key', 'name', 'remark', 'type', 'visible', 'value',
    ])
    // `visible` 是布尔（PostgreSQL 的列就是 boolean，sql.js 存 0/1）。
    expect((page.list[1] as ConfigView).visible).toBe(true)
    expect((page.list[2] as ConfigView).visible).toBe(false)
  })

  test('条件：category/remark/type/value 精确，key/name 模糊，visible 只认 true/false', async () => {
    const { db, service } = await fresh()
    await seedConfig(db)

    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { category: 'biz' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { key: 'init' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { name: '用户' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { type: '1' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { value: '阿达西' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { visible: 'false' })).total).toBe('1')
    // 空串等于不传（`values()` 丢空段）。
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { category: '', key: '' })).total).toBe('3')
    // 逗号切分后取第一段（真库实测 `?category=biz,url` 只按 `biz` 过滤）。
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { category: 'biz,url' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { type: '1,2' })).total).toBe('1')
    expect((await service.configPage({ pageNo: 1, pageSize: 10 }, { visible: 'true,false' })).total).toBe('2')

    for (const [condition, message] of [
      [{ visible: '1' }, '请求参数 visible 格式错误'],
      [{ visible: 'TRUE' }, '请求参数 visible 格式错误'],
      [{ type: 'abc' }, '请求参数 type 格式错误'],
      // 所有段都是空 → 视为没传，不报错（`values()` 丢空段后列表为空）。
      [{ type: ' , ' }, null],
    ] as const) {
      const outcome = await service
        .configPage({ pageNo: 1, pageSize: 10 }, condition)
        .then(() => null)
        .catch((caught: unknown) => caught)
      if (message === null) {
        expect(outcome).toBeNull()
        continue
      }
      expect(isPlatformError(outcome) && outcome.message).toBe(message)
    }
  })

  test('simple-list 认同一套条件但忽略排序', async () => {
    const { db, service } = await fresh()
    await seedConfig(db)

    const all = await service.configSimpleList({})
    // 顺序 = 表的物理顺序（主键升序），不是 `page` 的 `id DESC`。
    expect(all.map((row) => row.id)).toEqual(['2', '7', '2120913414637051904'])
    expect((await service.configSimpleList({ visible: 'false' })).map((row) => row.id)).toEqual(['2'])
  })

  test('get 与 get-value-by-key 的返回形状', async () => {
    const { db, service } = await fresh()
    await seedConfig(db)

    expect((await service.configGet('2'))?.key).toBe('system.user.init-password')
    expect(await service.configGet('0')).toBeNull()
    // `get-value-by-key` 回**数组**（`createQuery(...).select(value)` 的形状）。
    expect(await service.configValuesByKey('system.user.init-password')).toEqual(['123456'])
    // 空白 / 未命中都是 `[]`，不是 400 也不是 null。
    expect(await service.configValuesByKey('')).toEqual([])
    expect(await service.configValuesByKey('   ')).toEqual([])
    expect(await service.configValuesByKey('nope')).toEqual([])
  })
})

describe('方言分支', () => {
  /**
   * 记录连接：只证明「方言怎么影响 SQL 文本」。
   *
   * `ILIKE` 是 PostgreSQL 专有、`?` 与 `$n` 是两种占位符约定 —— 这些是**文本**上的
   * 分叉，用真实数据库证不了（sql.js 根本不接受 `$1`，PG 不接受 `?`）。
   * 真库上的行为由本文件其它用例（sql.js）与 182 的 PG 端到端分别覆盖。
   */
  class RecordingDb implements FoundationDbConnection {
    readonly statements: { readonly text: string; readonly params: readonly unknown[] }[] = []
    rows: readonly Record<string, unknown>[] = []

    constructor(readonly dialect: string) {}

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<{ rows: R[]; affected: number }> {
      this.statements.push({ text, params })
      return { rows: this.rows as unknown as R[], affected: this.rows.length }
    }

    async transaction<T>(fn: (session: FoundationDbSession) => Promise<T>): Promise<T> {
      return fn({
        query: <R extends object = Record<string, unknown>>(
          text: string,
          params: readonly unknown[] = [],
        ): Promise<FoundationDbQueryResult<R>> => this.query<R>(text, params),
      })
    }
  }

  test('postgres 用 ILIKE 与 $n，sqljs 用 LOWER(...) LIKE 与 ?', async () => {
    const postgres = new RecordingDb('postgres')
    await new FoundationService(postgres).dictDataPage({
      pageNo: 2, pageSize: 10, keyword: '产品', status: 1, dictType: 'node_type',
    })
    // 必须按 `LIMIT` 找那条：`COUNT(*) AS total` 也含 `SELECT`，用 `includes('SELECT')`
    // 会先命中计数语句，于是断言「带 LIMIT」的那句永远失败。
    const pgSelect = postgres.statements.find((statement) => statement.text.includes('LIMIT'))
    expect(pgSelect?.text).toContain('label ILIKE $1 ESCAPE')
    expect(pgSelect?.text).toContain('LIMIT $6 OFFSET $7')
    // COUNT 用的是同一套 WHERE，参数只有 5 个（不带 `LIMIT`/`OFFSET` 参数）。
    const pgCount = postgres.statements.find((statement) => statement.text.includes('COUNT(*)'))
    expect(pgCount?.params).toEqual(['%产品%', '%产品%', '%产品%', 1, 'node_type'])
    expect(pgSelect?.params).toEqual(['%产品%', '%产品%', '%产品%', 1, 'node_type', 10, 10])

    const sqljs = new RecordingDb('sqljs')
    await new FoundationService(sqljs).dictDataPage({
      pageNo: 1, pageSize: 1, keyword: '产品', status: null, dictType: null,
    })
    const sqljsSelect = sqljs.statements.find((statement) => statement.text.includes('LIMIT'))
    expect(sqljsSelect?.text).toContain('LOWER(label) LIKE LOWER(?) ESCAPE')
    expect(sqljsSelect?.text).not.toContain('$1')
    expect(sqljsSelect?.text).toContain('LIMIT ? OFFSET ?')
  })

  test('size 兜底分支在 postgres 上也走同一段代码', async () => {
    const postgres = new RecordingDb('postgres')
    const page = await new FoundationService(postgres).dictTypePage({
      pageNo: 1, pageSize: -1, keyword: null, status: null, dictType: null,
    })
    expect(page).toEqual({ list: [], total: '0' })
    // `-1` 走全量分支：只有一条 SELECT，没有 COUNT、没有 LIMIT。
    expect(postgres.statements.length).toBe(1)
    expect(postgres.statements[0]?.text).not.toContain('LIMIT')
    // 表限定列名：`ORDER BY id` 会被解析成输出别名 `CAST(id AS TEXT) AS id`（文本列）。
    expect(postgres.statements[0]?.text).toContain('ORDER BY system_dict_type.id DESC')
  })
})

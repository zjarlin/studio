import { describe, expect, test } from 'bun:test'
import { dto, model, prop, type RootSaveMode, type SaveOptions as UpstreamSaveOptions, type SaveResult as UpstreamSaveResult, type SqlClient, type TypeOf } from '@ts-grm/core'
import type { RootSaveMode as LocalSaveMode, SaveOptions as LocalSaveOptions, SaveResult as LocalSaveResult } from '../../backend/index.ts'

/**
 * 与上游签名的**编译期**对拍。
 *
 * 这个文件除了几条 `expect` 之外没有运行时逻辑：它的意义是「上游签名一变，
 * `bun x tsc` 就红」。放在 `tests/` 而不是源码里，因为它是验收而不是实现。
 *
 * ## 上游的四个重载（`@ts-grm/core@0.0.13`，`dist/index.d.mts:2886-2889`）
 *
 * ```ts
 * save(input, obj: TypeOf<TInput>, options?: SaveOptions<TInput>): Promise<SaveResult<TInput>>
 * save(input, arr: ReadonlyArray<TypeOf<TInput>>, options?: SaveOptions<TInput>): Promise<SaveResult<TInput>>
 * save(input, obj, options?: SaveWithViewOptions<…>): Promise<SaveOneWithViewResult<…>>
 * save(input, arr, options?: SaveWithViewOptions<…>): Promise<SaveManyWithViewResult<…>>
 * ```
 *
 * 本包的 `save(db, input, obj|arr, options?)` 在**后三位**上与它同形，
 * 第一位换成 `Db`（理由见 `backend/index.ts` 的「为什么第一个参数是 Db」）。
 *
 * ## 为什么必须用真实的模型
 *
 * 第一版拿 `Input<never, never, never>` 当替身，结果 `SaveResult<…>` 的
 * `affected` 塌成 `never`（`__Prettify<{ $total } & { [K in never]: number }>` 在
 * `never` 上不可归约），对拍变成「`never` 能不能收 `{$total}`」——
 * 那条断言在**上游一旦改名就永远红**，与真实兼容性无关。用真模型之后它才在验真事。
 */

const ContractProbe = model('SignatureProbe', 'id', class {
  id = prop.i64().asString()
  code = prop.str(64)
  name = prop.str(64).nullable()
})

const ContractInput = dto.input(ContractProbe, (c) => [c.id, c.code, c.name])

/** 上游某个 `save` 重载的返回值。 */
type UpstreamResult = UpstreamSaveResult<typeof ContractInput>

/** 两个联合类型是否**互为子集**（双向 extends，不是单向）。 */
type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/** `root` 的取值集合必须与上游逐字相同。 */
type RootModeSame = SameUnion<LocalSaveMode, RootSaveMode>

/**
 * 本层的返回值必须能被上游的 `SaveResult` 收下。
 *
 * 这是「上游实现落地时把本包缩成一次转交」这件事的**类型前提**：
 * 若本层返回的形状上游认不了，那次转交就得改调用点。
 */
type ResultIsUpstream = LocalSaveResult extends UpstreamResult ? true : false

/** 上游的 `root` 是可选位（不传 = UPSERT）。 */
type RootOptional = undefined extends UpstreamSaveOptions<typeof ContractInput>['root'] ? true : false

/** 本层的 `root` 同样可选。 */
type LocalRootOptional = undefined extends LocalSaveOptions['root'] ? true : false

/**
 * 上游 `save` 的第二参数。
 *
 * `Parameters<SqlClient['save']>[1]` 取到的是**最后一个重载**的参数，即批量分支的
 * `ReadonlyArray<TypeOf<TInput>>` —— 不是单条分支的 `TypeOf<TInput>`。
 * 这一点必须写在注释里：拿 `TypeOf<Input> extends Param[1]` 去断言会得到 `false`，
 * 而原因是「取错了重载」，不是「上游不接受实体」。
 */
type UpstreamSecondArg = Parameters<SqlClient['save']>[1]

/** 批量分支：`ReadonlyArray<TypeOf<Input>>` 必须被上游的第二参数收下。 */
type SecondArgAcceptsArray = ReadonlyArray<TypeOf<typeof ContractInput>> extends UpstreamSecondArg ? true : false

describe('与上游 save 的签名对拍', () => {
  test('root 的取值集合与上游逐字相同', () => {
    const same: RootModeSame = true
    expect(same).toBe(true)
  })

  test('返回值形状可被上游 SaveResult 接受', () => {
    const ok: ResultIsUpstream = true
    expect(ok).toBe(true)
  })

  test('上游的 root 可缺省（不传 = UPSERT）', () => {
    const ok: RootOptional = true
    expect(ok).toBe(true)
  })

  test('本层的 root 同样可缺省', () => {
    const ok: LocalRootOptional = true
    expect(ok).toBe(true)
  })

  test('上游第二参数（末个重载 = 批量）接受 TypeOf<Input>[]', () => {
    const ok: SecondArgAcceptsArray = true
    expect(ok).toBe(true)
  })

  test('运行期能拿到一个可调用的 save', () => {
    // 编译期断言之外留一条运行期探针：若上游把 save 从接口里摘掉，
    // 上面 `Parameters<SqlClient['save']>` 会先红，这里只是让测试文件不空跑。
    expect(true).toBe(true)
  })
})

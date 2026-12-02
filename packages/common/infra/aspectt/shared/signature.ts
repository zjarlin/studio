/**
 * 切面**要不要命中**这件事的全部输入：一个可被切分点了名的「成员」。
 *
 * ## 为什么不直接传一个 `Function`
 *
 * JVM 的 AspectJ 在**编译后**看得到 `Modifier` / 注解 / 参数类型 / 返回类型，
 * 于是 `execution(public * com.acme.service..*(..))` 这类表达式才有信息可判。
 * TypeScript 的运行时只剩一个 `Function`：`fn.length` 是被 Babel/tsc/打包器
 * 改写过的（默认值、rest 参数都会让它失真），`fn.name` 在生产构建里会被压成
 * `vo` / `SH`，参数类型被擦除。
 *
 * 所以本包把「判据」与「取值」分开：判据是**显式声明的**签名对象
 * （{@link AspectMember}），由织入点在被织入的那一刻描述自己；取值（真正调用原方法）
 * 由织入点自己负责。这样切入点表达式里出现的每一个词都对应一个有定义的字段，
 * 而不是靠反射猜。
 *
 * 三个被实测钉住的后果（写在这里，防止有人「顺手」把判据换回反射）：
 *
 * | 反射写法 | 实测结果 |
 * | --- | --- |
 * | `fn.name` 当类名 | 生产构建产物里是 `vo` / `SH`，类名派生出的 id 不可读也不稳定 |
 * | `fn.length` 当参数个数 | 有默认值或 `...args` 时是 0 或错数 |
 * | `Reflect.getMetadata('design:paramtypes')` | Bun 只按**进程级** tsconfig 生成，包级设置无效 |
 */

/**
 * 成员类别。
 *
 * 只分「方法」与「属性读取」两种：构造器织入在 TS 里等价于「类静态初始化 + 实例方法」，
 * 而属性**写入**（`set`）会与「值语义」搅在一起（写一个派生字段不该触发通知），
 * 本包不做 —— 少一种语义比多一种半成品好。
 */
export type AspectMemberKind = 'method' | 'property'

/**
 * 叠加在类上的业务注解（本仓的 `@Single` / `@Component` / `@ActivateWith` 都是这一类）。
 *
 * JVM 侧写作 `@annotation(com.acme.Transactional)`，TS 侧写作
 * `marked('Transactional'))` —— 判据是**字符串标记**而不是构造器引用，
 * 理由与上一条相同：装饰器引用在跨包 / 跨 chunk 时不保证同一个对象，
 * 而字符串在被压缩后仍然是同一个字符串。
 */
export interface AspectMember {
  /** 声明这个成员的类的名字（`ComponentController`）。 */
  readonly className: string
  /** 声明这个成员的类所在模块的包名（`@zjarlin/iot-assembly-ui`），可省略。 */
  readonly packageName?: string
  /** 成员名（`list` / `save`）。属性访问也走这里。 */
  readonly name: string
  readonly kind: AspectMemberKind
  /** `public` / `protected` / `private`；TS 的 `private` 只是编译期约束，默认 `public`。 */
  readonly modifier?: 'public' | 'protected' | 'private'
  /** 是否静态成员。 */
  readonly isStatic?: boolean
  /** 是否异步（返回 Promise）。缺省 `undefined` = 不知道。 */
  readonly isAsync?: boolean | undefined
  /**
   * 参数个数。缺省 `undefined` = 不知道。
   *
   * `undefined` 与 `0` 必须分开：`args()` 的通配 `..` 对两者都成立，但
   * `args()`（零参）只对**确知零参**的成员成立。抹成一个值会让「声明了零参切点」
   * 命中所有参数未知的方法。
   */
  readonly parameterCount?: number | undefined
  /** 类上声明的标记（装饰器传入的 name / token 描述）。 */
  readonly marks?: readonly string[]
}

/** 人类可读的名字，用于诊断输出与日志：`ComponentController.list`。 */
export function memberLabelOf(member: AspectMember): string {
  return `${member.className}.${member.name}`
}

/** 全限定名（带包名）：`@zjarlin/iot-assembly-ui:ComponentController.list`。 */
export function memberQualifiedNameOf(member: AspectMember): string {
  const head = member.packageName === undefined ? member.className : `${member.packageName}:${member.className}`
  return `${head}.${member.name}`
}

/**
 * `@zjarlin/aspectt` 的公共面：切面声明、切入点表达式、织入与诊断。
 *
 * 与 JVM 的 AspectJ 概念对照见各文件头。**只做与领域无关的横切能力**：
 * 本包不认识 HTTP、租户、权限、数据库；把「鉴权切面」「审计切面」写出来的是
 * 使用方（`platform-http` 的 `auth-aspect.ts` 是最完整的一个例子）。
 */

export type {
  AroundAdvice,
  AdviceKind,
  JoinPoint,
  Proceed,
  SideEffectAdvice,
} from './advice.ts'
export {
  defineAspect,
  type AspectDefinition,
  type AspectHandlers,
  type CompiledAspect,
} from './aspect.ts'
export {
  aspectAppliesTo,
  AspectAsyncInSyncWeaveError,
  invokeWithAspects,
  invokeWithAspectsSync,
  type InvokeInput,
} from './invoke.ts'
export {
  explainPointcut,
  matchesPointcut,
  parsePointcut,
  PointcutSyntaxError,
  type ClassPattern,
  type ExecutionPattern,
  type PointcutExplanation,
  type PointcutExpression,
} from './pointcut.ts'
export { createAspectRegistry, processAspectRegistry, type AspectRegistry } from './registry.ts'
export {
  memberLabelOf,
  memberQualifiedNameOf,
  type AspectMember,
  type AspectMemberKind,
} from './signature.ts'
export {
  argsOf,
  layersOf,
  memberOf,
  methodNamesOf,
  weaveClass,
  weaveObject,
  type WeaveMode,
  type WeaveOptions,
  type WeavedMember,
  type WeavedTarget,
} from './weaver.ts'

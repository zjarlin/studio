/**
 * 读 `PlcSessionContext.protocolParams` 的小工具。
 *
 * 为什么需要它：URI 解析已经做过一次强类型校验（`coerceParameter`），但
 * `protocolParams` 的类型是 `Record<string, string | number | boolean>`，
 * 各驱动都要写一遍「取出来、判 number、没有就用默认值」。这份判据写五遍就会漂：
 * 有人写成 `Number(value)`、有人写成 `value as number`，后者在传错值时静默变成
 * `undefined` 并落到默认值 —— 正是 URI 层要消灭的那种「配了不生效」。
 *
 * 所以只留一处，取值不合法时**不抛**，直接用默认值：这里的入参已经是校验过的，
 * 走到「类型不符」只可能是库内部调用（扁平入口），此时抛错反而会把正常运行打挂。
 */

/** 整数参数；缺省或类型不符时返回 `fallback`。 */
export function intParam(
  value: string | number | boolean | undefined,
  fallback: number,
): number {
  return typeof value === "number" && Number.isInteger(value) ? value : fallback
}

/** 布尔参数；缺省或类型不符时返回 `fallback`。 */
export function boolParam(
  value: string | number | boolean | undefined,
  fallback: boolean,
): boolean {
  return typeof value === "boolean" ? value : fallback
}

/**
 * 可选整数参数：缺省或类型不符时返回空对象，用来展开进 options。
 *
 * 写成 `(name, value) => ({ [name]: n })` 而不是返回 `number | undefined`，
 * 是为了在调用点直接 `...optionalInt("network", params["network-no"])`，
 * 不必为每个可选字段写一遍 `...(x === undefined ? {} : { x })`。
 */
export function optionalInt<K extends string>(
  name: K,
  value: string | number | boolean | undefined,
): { [P in K]?: number } {
  if (typeof value !== "number" || !Number.isInteger(value)) return {}
  return { [name]: value } as { [P in K]?: number }
}

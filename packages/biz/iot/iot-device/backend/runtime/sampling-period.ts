/** 按本轮起点计算周期；慢轮次跳过错过的时隙，不突发补采。 */
export function nextSamplingTime(start: number, finish: number, intervalMillis: number): number {
  const period = Math.max(1, intervalMillis)
  const slots = Math.max(1, Math.ceil((finish - start) / period))
  return start + slots * period
}

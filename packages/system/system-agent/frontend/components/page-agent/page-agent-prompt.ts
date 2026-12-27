/** 页面助手发给模型的系统提示词。空串和空值丢掉，只含空白的片段保留，片段之间空一行。 */
export function composePageAgentPrompt(parts: readonly (string | null | undefined | false)[]): string {
  const kept: string[] = []
  for (const part of parts) {
    if (part) kept.push(part)
  }
  return kept.join('\n\n')
}

/** 复制给外部 harness 的正文。没有可复制内容时抛错，面板据此提示当前没有提示词。 */
export function harnessPagePrompt(parts: readonly (string | null | undefined | false)[]): string {
  const text = composePageAgentPrompt(parts)
  if (!text.trim()) throw new Error('当前没有可复制的提示词')
  return text
}

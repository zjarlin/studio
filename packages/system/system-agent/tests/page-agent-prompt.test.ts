import { expect, test } from 'bun:test'
import * as fc from 'fast-check'
import { composePageAgentPrompt, harnessPagePrompt } from '../frontend/components/page-agent/page-agent-prompt.ts'

const gap = fc.constantFrom('', null, undefined, false as const)
const visible = fc.string({ minLength: 1, maxLength: 24 }).filter((value) => value.trim().length > 0 && !value.includes('\n\n'))
const blank = fc.array(fc.constantFrom(' ', '\t'), { minLength: 1, maxLength: 6 }).map((chars) => chars.join(''))

test('空片段被丢掉，有正文的片段按原顺序用空行接上，并能原样复制', async () => {
  await fc.assert(fc.asyncProperty(
    fc.array(visible, { minLength: 1, maxLength: 5 }),
    fc.array(gap, { maxLength: 4 }),
    async (texts, gaps) => {
      const mixed: (string | null | undefined | false)[] = []
      for (let index = 0; index < texts.length; index += 1) {
        mixed.push(texts[index]!)
        if (index < gaps.length) mixed.push(gaps[index]!)
      }
      const joined = texts.join('\n\n')
      expect(composePageAgentPrompt(mixed)).toBe(joined)
      expect(harnessPagePrompt(mixed)).toBe(joined)
    }
  ))
})

test('没有可复制正文时拒绝复制，只含空白的片段也不会变成可复制提示词', async () => {
  await fc.assert(fc.asyncProperty(
    fc.array(fc.oneof(gap, blank), { maxLength: 6 }),
    async (parts) => {
      expect(composePageAgentPrompt(parts).trim()).toBe('')
      expect(() => harnessPagePrompt(parts)).toThrow(/没有可复制的提示词/)
    }
  ))
})

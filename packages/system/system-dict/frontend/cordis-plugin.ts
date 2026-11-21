import type { Plugin } from '@deepseek-ai/cordis'
import { configureHostDict } from '@ui-kit/host/dict'
import { getDictMap, getDictOptions, loadDictOptions } from '@ui-kit/utils/dict'

export default {
  name: 'system-dict/options',
  apply(ctx) {
    ctx.effect(() => configureHostDict({ getDictMap, getDictOptions, loadDictOptions }))
  },
} satisfies Plugin

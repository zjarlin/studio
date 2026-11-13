import { messages as shellMessages } from '@ui-kit/locales'
import { messages as exampleMessages } from '@/features/examples/messages'

// 教学例子的词条只留在模板，壳词条由共享包维护。
export const t = (key: string): string => exampleMessages[key] ?? shellMessages[key] ?? key

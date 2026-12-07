/**
 * 对话意图识别。
 *
 * 逐条照搬旧插件 `service/classifier.rs`：四类意图（问候 / 查找 / 保存 / 交给模型），
 * 以及「复合句不算查找」这类保守判据。它是**收件时**（决定 `recorded`）与
 * **路由时**（`POST /route`）共用的唯一实现 —— 两处各写一份判据时，同一句话
 * 会在「已记录」与「要整理」之间来回跳，而现象是「说你好也被整理」或
 * 「让它记住却没存」。
 */
export type ChatIntent = 'greeting' | 'save' | 'recall' | 'model'

export interface Decision {
  readonly intent: ChatIntent
  readonly query: string
}

const GREETINGS = [
  'hi',
  'hello',
  'hey',
  '你好',
  '您好',
  '嗨',
  '哈喽',
  '在吗',
  '早上好',
  '下午好',
  '晚上好',
]

const COMPLEX =
  /(分析|比较|对比|总结|归纳|解释|为什么|为何|怎么|如何|建议|规划|设计|推理|翻译|生成|撰写|编写|\b(analy[sz]e|compare|summari[sz]e|explain|why|how|recommend|plan|write|translate)\b)/

const SAVE =
  /^(?:请)?(?:帮我)?(?:记下|记住|记录|保存|备忘|收下)(?:来)?[\s:：，,][\s\S]+|[\s\S]+[，,。\s](?:请)?(?:帮我)?(?:记下|记住|保存|记录)(?:来)?[。!！]*$|^(?:remember|save|note)\s+[\s\S]+/

const FACT = /^(.{2,80}?)(?:是什么|是啥|在哪里|在哪儿|在哪|是多少|是哪天|是什么时候)[？?。!！]*$/

const COMPOUND = /然后|并且|顺便|以及|\band\b/

const SECRET_REFERENCE = /\[\[secret:[a-f0-9]{32}\]\]/gi

export function classify(sanitized: string): Decision {
  const text = sanitized.trim()
  const greeting = text.replace(/[!！?？.。~～]+$/u, '').toLowerCase()
  if (GREETINGS.includes(greeting)) return { intent: 'greeting', query: text }

  const question = text.replace(SECRET_REFERENCE, '').trim()
  const comparable = question.toLowerCase()
  if (COMPLEX.test(comparable)) return { intent: 'model', query: question }

  const hasReference = new RegExp(SECRET_REFERENCE.source, 'i').test(text)
  if (!hasReference && !question.includes('\n') && !question.includes(';') && !question.includes('；') && [...question].length <= 180) {
    const subject = lookupSubject(question)
    if (subject !== null) return { intent: 'recall', query: subject }
  }

  const structured = question.trimStart().startsWith('{') || question.trimStart().startsWith('[')
  if (SAVE.test(comparable) || structured || (hasReference && !question.includes('?') && !question.includes('？'))) {
    return { intent: 'save', query: question }
  }
  return { intent: 'model', query: question }
}

/** 查找意图的主语抽取：去掉「请 / 帮我 / 查找…」前缀，或取「X 是什么」的 X。 */
function lookupSubject(question: string): string | null {
  const lower = question.toLowerCase()
  let subject: string | null = null
  const prefixes = ['请', '帮我', '查找', '搜索', '检索', '查一下', '查下', '找一下', '找下', '找出', '查询', '查阅', '查看']
  for (const prefix of prefixes) {
    if (lower.startsWith(prefix)) {
      const rest = lower.slice(prefix.length).replace(/^[:：\s]+/u, '')
      if (rest !== '') {
        subject = rest
        break
      }
    }
  }
  if (subject === null) {
    for (const prefix of ['find', 'search', 'search for', 'look up', 'lookup', 'show']) {
      if (lower.startsWith(prefix)) {
        const rest = lower.slice(prefix.length).trim()
        if (rest !== '') {
          subject = rest
          break
        }
      }
    }
  }
  if (subject === null) {
    const match = FACT.exec(lower)
    subject = match?.[1] ?? null
  }
  if (subject === null) return null
  const value = subject.trim().replace(/[?？。!！]+$/u, '')
  if (value === '' || /[,，。？?]/.test(value) || COMPOUND.test(value)) return null
  return value
}

/** 检索词切分（图谱召回用）：中文按二元组展开，去停用词，最多 12 个。 */
export function recallTerms(question: string): string[] {
  const stop = [
    '帮我', '一下', '找下', '记下', '密码', '什么', '我的', '怎么', '这个', '是啥', 'secret',
    'password', 'username', 'token',
  ]
  const words = question
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => [...word].length >= 2 && [...word].length <= 80)
  const original = [...words]
  for (const word of original) {
    if (/[\u4e00-\u9fff]/u.test(word)) {
      const chars = [...word]
      for (let index = 0; index + 1 < chars.length; index += 1) {
        words.push(chars.slice(index, index + 2).join(''))
      }
    }
  }
  const kept = words.filter((word) => !stop.includes(word))
  return [...new Set(kept)].sort().slice(0, 12)
}

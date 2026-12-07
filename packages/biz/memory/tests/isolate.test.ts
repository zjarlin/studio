import { describe, expect, test } from 'bun:test'
import { isolate, secretLabelOfExplanation, sourceTitleOf, wikiLinksOf } from '../backend/service/isolate.ts'

/**
 * 秘密隔离的判据用例。
 *
 * 七条**逐条照搬**旧插件 `service/isolate.rs` 的 `mod tests`（那是它的安全边界）：
 * 抄判据而不是「重写一批看起来合理的用例」，因为两份实现的黄金判据本来就该是同一批
 * 输入 → 同一批输出。新增的三条（标题 / 双向链接 / 澄清文案）对应 `sourceTitleOf`
 * 与 `secretLabelOfExplanation`，旧插件没有单测，这里补上是为了让「截图里显示的标题」
 * 与「分享页的标题」不各写一份。
 */

describe('isolate：赋值形态', () => {
  test('抽出赋值并复用同一个引用', () => {
    const result = isolate('password: canary\n再次 canary')
    expect(result.quarantined).toBe(false)
    expect(result.secrets).toHaveLength(1)
    expect(result.text).not.toContain('canary')
    expect(result.text).toContain('[[secret:')
  })

  test('未知的秘密引用整段暂存', () => {
    const result = isolate('[[secret:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]]')
    expect(result.quarantined).toBe(true)
    expect(result.text).toBe('[资料已保密暂存，等待补充说明]')
  })

  test('含糊的秘密不做部分披露', () => {
    const ambiguous = [
      'password:',
      '-----BEGIN PRIVATE KEY-----\npartial',
      'password: canary has spaces',
      'authorization: Bearer opaque-value',
      'password: |\n  multiline-canary',
      'password: !!str canary',
      'R'.repeat(48),
    ]
    for (const input of ambiguous) {
      const result = isolate(input)
      expect(result.quarantined, input).toBe(true)
      expect(result.text).toBe('[资料已保密暂存，等待补充说明]')
    }
  })

  test('普通问句与环境变量行不被误伤', () => {
    for (const input of ['帮我找一下网站的密码', '记一下：下周整理项目资料', 'APP_ID=visible-app']) {
      const result = isolate(input)
      expect(result.quarantined, input).toBe(false)
      expect(result.text).toBe(input)
    }
  })
})

describe('isolate：URL / JSON / 元数据', () => {
  test('URL 口令、转义副本与键名都受保护', () => {
    const url = isolate('postgres://user:canary-password@db.example/data')
    expect(url.quarantined).toBe(false)
    expect(url.text).not.toContain('canary-password')

    const quoted = isolate(
      '{"password":"canary\\"quoted","note":"canary\\"quoted","canary\\"quoted":"ordinary"}',
    )
    expect(quoted.quarantined).toBe(false)
    expect(quoted.text).not.toContain('canary')
    const value = JSON.parse(quoted.text) as Record<string, string>
    expect(value.password).toBe(value.note)

    const labelled = isolate('{"canary_password":"canary"}')
    expect(labelled.quarantined).toBe(false)
    expect(labelled.secrets[0]?.label).not.toContain('canary')
  })

  test('JSON 保留普通字段、同名秘密只抽一次', () => {
    const result = isolate(
      '{"username":"alice","password":"canary","note":"again canary","nested":[{"title":"project","body":"hello"}]}',
    )
    expect(result.quarantined).toBe(false)
    expect(result.secrets).toHaveLength(1)
    expect(result.secrets[0]?.value).toBe('canary')
    const safe = JSON.parse(result.text) as {
      username: string
      note: string
      nested: Array<{ body: string }>
    }
    expect(safe.username).toBe('alice')
    expect(safe.nested[0]?.body).toBe('hello')
    expect(result.text).not.toContain('canary')
  })

  test('嵌套字符串里的秘密同样抽走，普通文本留下', () => {
    const result = isolate(
      '{"notes":["hello","password: hidden","Bearer bearer-value"],"escaped":"api_key: \\"another-value\\""}',
    )
    expect(result.quarantined).toBe(false)
    expect(result.secrets).toHaveLength(3)
    expect(result.text).toContain('hello')
    expect(result.text).not.toContain('hidden')
    expect(result.text).not.toContain('bearer-value')
    expect(result.text).not.toContain('another-value')
  })

  test('已授权的引用保留、不新建秘密', () => {
    const id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const reference = `[[secret:${id}]]`
    const payload = JSON.stringify([
      { draft: { title: 'account', content: `password: ${reference}` }, secretIds: [id] },
    ])
    const result = isolate(payload, [id])
    expect(result.quarantined).toBe(false)
    expect(result.secrets).toHaveLength(0)
    expect(result.text).toContain(reference)

    const nested = JSON.stringify({
      draft: { content: JSON.stringify({ password: reference, note: 'alice' }) },
    })
    const nestedResult = isolate(nested, [id])
    expect(nestedResult.quarantined).toBe(false)
    expect(nestedResult.secrets).toHaveLength(0)
    expect(nestedResult.text).toContain(reference)
  })
})

describe('sourceTitleOf / wikiLinksOf', () => {
  test('JSON 取已知字段，纯文本取第一行', () => {
    expect(sourceTitleOf('{"project":"Aurora","password":"x"}')).toBe('Aurora')
    expect(sourceTitleOf('{"password":"x"}')).toBe('账号与资料')
    expect(sourceTitleOf('第一行\n第二行')).toBe('第一行')
    expect(sourceTitleOf('password: [[secret:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]]')).toBe(
      'password: [保密字段]',
    )
    expect(sourceTitleOf('   ')).toBe('新资料')
  })

  test('双向链接最多 40 条且跳过秘密引用', () => {
    expect(wikiLinksOf('见 [[Aurora]] 与 [[Aurora|项目]]，还有 [[secret:x]]')).toEqual([
      'Aurora',
      'Aurora',
    ])
    const many = Array.from({ length: 50 }, (_, index) => `[[n${index}]]`).join('')
    expect(wikiLinksOf(many)).toHaveLength(40)
  })
})

describe('secretLabelOfExplanation', () => {
  test('只有指名道姓的一句才解除暂存', () => {
    expect(secretLabelOfExplanation('上一条是密码')).toBe('密码')
    expect(secretLabelOfExplanation('刚才那段内容全部都是口令。')).toBe('口令')
    expect(secretLabelOfExplanation('上一条内容是一个密码，请记好')).toBeNull()
    expect(secretLabelOfExplanation('这条是密码')).toBeNull()
  })
})

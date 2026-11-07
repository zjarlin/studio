import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUILTIN_FUNCTIONS,
  completeMembers,
  filterNames,
  functionPrototype,
  parse,
  run,
  tokenize,
  positionOf
} from './scada-script.mjs'

// 白皮书 §5.7.10：脚本支持赋值、条件、多分支、循环、跳转语句与内置函数库。

test('tokenize 识别数字、字符串、标识符、关键字与运算符，并跳过注释', () => {
  const tokens = tokenize("x = 3.5 + 1 ' 注释\n y = \"a\"")
  assert.deepEqual(
    tokens.map((token) => token.value),
    ['x', '=', 3.5, '+', 1, 'y', '=', 'a']
  )
  assert.equal(tokens[0].type, 'ident')
  assert.equal(tokens[1].type, 'op')
  assert.equal(tokens[2].type, 'number')
  assert.equal(tokens[5].type, 'ident')
  assert.equal(tokens[7].type, 'string')
})

test('语法错误带行列位置，编辑器可以定位到具体位置', () => {
  // 偏移 → 行列：一行一列起算。
  assert.deepEqual(positionOf('a\nbb\nc', 0), { line: 1, column: 1 })
  assert.deepEqual(positionOf('a\nbb\nc', 2), { line: 2, column: 1 })
  assert.deepEqual(positionOf('a\nbb\nc', 4), { line: 2, column: 3 })
  assert.deepEqual(positionOf('a\nbb\nc', 99), { line: 3, column: 2 })
  assert.deepEqual(positionOf('', 0), { line: 1, column: 1 })

  // 缺少关键字 end：报在脚本末尾的行列，且保留原始中文消息。
  const missing = (() => {
    try {
      parse('if x > 1 then\ny = 1\n')
      return null
    } catch (error) {
      return error
    }
  })()
  assert.equal(missing.name, 'ScriptSyntaxError')
  assert.equal(missing.line, 2)
  assert.match(missing.message, /^第 2 行第 4 列：/)
  assert.match(missing.detail, /缺少关键字 end/)

  // 无法识别的符号：定位到该符号所在列。
  const symbol = (() => {
    try {
      parse('a = 1\nb = @')
      return null
    } catch (error) {
      return error
    }
  })()
  assert.equal(symbol.line, 2)
  assert.ok(symbol.column >= 4 && symbol.column <= 5, symbol.column)
  assert.match(symbol.detail, /无法识别的脚本符号/)

  // 运行期错误（未定义标识符）不带行列，避免与语法错误混淆。
  const runtime = (() => {
    try {
      run('x = nope')
      return null
    } catch (error) {
      return error
    }
  })()
  assert.equal(runtime.name, 'Error')
  assert.equal(runtime.line, undefined)
})

test('tokenize 遇无法识别的字符直接报错', () => {
  assert.throws(() => tokenize('x = @'), /无法识别的脚本符号/)
})

test('赋值语句写入变量', () => {
  const result = run('a = 1\nb = a + 2')
  assert.equal(result.variables.a, 1)
  assert.equal(result.variables.b, 3)
})

test('条件语句 if/elseif/else 按分支选择', () => {
  const source = 'x = 5\nif x > 10 then\ny = "big"\nelseif x > 3 then\ny = "mid"\nelse\ny = "small"\nend'
  assert.equal(run(source).variables.y, 'mid')
  assert.equal(run('x = 1\nif x > 10 then\ny = 1\nelse\ny = 2\nend').variables.y, 2)
})

test('多分支语句 select case 命中匹配分支，否则走 case else', () => {
  const source = 'level = 2\nselect case level\ncase 1\nr = "a"\ncase 2\nr = "b"\ncase else\nr = "z"\nend'
  assert.equal(run(source).variables.r, 'b')
  assert.equal(run('level = 9\nselect case level\ncase 1\nr = "a"\ncase else\nr = "z"\nend').variables.r, 'z')
})

test('while 循环与 exit 跳转', () => {
  const source = 'i = 0\nsum = 0\nwhile i < 10\ni = i + 1\nsum = sum + i\nif i = 3 then\nexit while\nend\nend'
  assert.equal(run(source).variables.sum, 6)
})

test('跳转语句 goto 跳到标签，未知标签报错', () => {
  const result = run('i = 0\nloop:\ni = i + 1\nif i < 3 then\ngoto loop\nend')
  assert.equal(result.variables.i, 3)
  assert.throws(() => run('goto missing'), /goto 目标不存在：missing/)
})

test('do-until 循环至少执行一次', () => {
  const source = 'i = 5\ndo\ni = i + 1\nuntil i > 3'
  assert.equal(run(source).variables.i, 6)
})

test('for 循环含 step 与负向步长', () => {
  assert.equal(run('s = 0\nfor k = 1 to 5\ns = s + k\nnext').variables.s, 15)
  assert.equal(run('s = 0\nfor k = 1 to 10 step 2\ns = s + k\nnext').variables.s, 25)
  assert.equal(run('s = ""\nfor k = 3 to 1 step -1\ns = s & k\nnext').variables.s, '321')
})

test('内置数学与字符串函数', () => {
  const result = run('a = Abs(-3)\nb = Max(2, 7)\nc = Mid("hello", 2, 3)\nd = UCase("abc")')
  assert.equal(result.variables.a, 3)
  assert.equal(result.variables.b, 7)
  assert.equal(result.variables.c, 'ell')
  assert.equal(result.variables.d, 'ABC')
})

test('时间函数使用上下文基准时间，保证可复现', () => {
  const result = run('t = Now()\ny = Year(t)\ns = FormatTime(t, "YYYY-MM-DD")', {
    context: { now: Date.UTC(2026, 9, 9, 1, 2, 3) }
  })
  assert.equal(result.variables.y, 2026)
  assert.equal(result.variables.s, '2026-10-09')
})

test('安全管理函数按上下文权限判定', () => {
  const sandbox = { context: { permissions: ['alarm.ack'], user: 'operator' } }
  assert.equal(run('p = HasPermission("alarm.ack")', sandbox).variables.p, true)
  assert.equal(run('p = HasPermission("point.write")', sandbox).variables.p, false)
  assert.equal(run('u = CurrentUser()', sandbox).variables.u, 'operator')
})

test('对象成员读取与赋值', () => {
  const objects = { pump: { speed: 1200, name: 'P101' } }
  const result = run('v = pump.speed\npump.speed = v + 100\nn = pump.name', { objects })
  assert.equal(result.variables.v, 1200)
  assert.equal(objects.pump.speed, 1300)
  assert.equal(result.variables.n, 'P101')
})

test('读取不存在的成员报错而非静默 undefined', () => {
  assert.throws(() => run('x = pump.missing', { objects: { pump: { speed: 1 } } }), /对象没有成员：missing/)
})

test('未定义标识符与函数直接报错', () => {
  assert.throws(() => run('x = nope'), /未定义的标识符：nope/)
  assert.throws(() => run('x = NoSuchFunction(1)'), /未定义的函数：NoSuchFunction/)
})

test('自定义函数按 body 复用，可选参数有默认约束', () => {
  const sandbox = {
    functions: {
      Clamp: {
        params: [{ name: 'x', type: 'number' }, { name: 'low', type: 'number' }, { name: 'high', type: 'number' }],
        returns: 'number',
        body: 'if x < low then\nClamp = low\nelseif x > high then\nClamp = high\nelse\nClamp = x\nend'
      }
    }
  }
  const execution = run('r = Clamp(20, 0, 10)', sandbox)
  assert.equal(execution.variables.r, 10)
  assert.throws(() => run('r = Clamp(1)', sandbox), /需要 3~3 个参数/)
})

test('死循环被步数上限拦截', () => {
  assert.throws(() => run('while true\nx = 1\nend', {}, { maxSteps: 1000 }), /步数超过/)
})

test('名称过滤按前缀列出变量、对象与函数', () => {
  const names = filterNames('ab', { variables: { abc: 1 }, objects: { abandoned: {} }, functions: { Abs: {} } })
  assert.deepEqual(
    names.map((item) => item.name).sort(),
    ['abc', 'Abs', 'abandoned'].sort()
  )
  // 大小写不敏感
  assert.ok(filterNames('AB', { variables: { abc: 1 } }).some((item) => item.name === 'abc'))
  // 内置函数始终可见，且不因同名重复
  const all = filterNames('', {})
  assert.ok(all.some((item) => item.name === 'Abs' && item.kind === 'function'))
  assert.equal(all.filter((item) => item.name === 'Abs').length, 1)
})

test('名称提示在对象后列出全部成员', () => {
  const members = completeMembers('pump', { objects: { pump: { speed: 1200, name: 'P101', start: () => 0 } } })
  const byName = Object.fromEntries(members.map((item) => [item.name, item]))
  assert.equal(byName.speed.kind, 'property')
  assert.equal(byName.speed.type, 'number')
  assert.equal(byName.start.kind, 'function')
  assert.deepEqual(members.map((item) => item.name).length, 3)
})

test('函数原型提示给出参数类型、数量与可选标记', () => {
  const prototype = functionPrototype('Round')
  assert.equal(prototype.returns, 'number')
  assert.deepEqual(prototype.params, [
    { name: 'x', type: 'number', optional: false },
    { name: 'digits', type: 'number', optional: true }
  ])
  const custom = functionPrototype('Clamp', { functions: { Clamp: { params: [{ name: 'x', type: 'number' }], returns: 'number', body: 'Clamp = x' } } })
  assert.equal(custom.params[0].name, 'x')
  assert.equal(functionPrototype('Nope'), null)
})

test('内置函数库覆盖安全、数学、字符串、时间与对象五类', () => {
  const categories = new Set(Object.values(BUILTIN_FUNCTIONS).map((definition) => definition.category))
  assert.deepEqual([...categories].sort(), ['math', 'object', 'security', 'string', 'time'])
})

test('混合脚本：对象复用 + 多分支 + 循环 + 安全函数', () => {
  const objects = { tank: { level: 85 } }
  const sandbox = { objects, context: { permissions: ['alarm.raise'] } }
  const source = [
    'status = ""',
    'if tank.level > 80 and HasPermission("alarm.raise") then',
    'status = "high"',
    'else',
    'status = "ok"',
    'end',
    'total = 0',
    'for k = 1 to 3',
    'total = total + k',
    'next'
  ].join('\n')
  const result = run(source, sandbox)
  assert.equal(result.variables.status, 'high')
  assert.equal(result.variables.total, 6)
})

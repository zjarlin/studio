// 例外台账的口径：缺 reason/plan 是台账损坏，代码合规后条目仍留着是失效。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultException,
  matchesException,
  splitByBaseline,
  validateExceptions,
} from "../baseline.mjs";

const item = {
  rule: "page-deep-element",
  file: "studio/packages/biz/demo/index.vue",
  symbol: ":deep(.el- x1)",
};

test("R5.1 例外缺 reason / plan / rule / file 都是台账损坏", () => {
  assert.deepEqual(validateExceptions([{ ...defaultException(item) }]), []);
  const problems = validateExceptions([{ rule: "x", file: "y" }]);
  assert.equal(problems.length, 2);
  assert.ok(problems.some((p) => p.includes("reason")));
  assert.ok(problems.some((p) => p.includes("plan")));
});

test("R5.2 命中例外被豁免；代码合规后同一条例外变成 stale", () => {
  const exception = defaultException(item);
  assert.equal(matchesException(exception, item), true);
  assert.deepEqual(splitByBaseline([item], [exception]), {
    violations: [],
    stale: [],
  });
  assert.deepEqual(splitByBaseline([], [exception]), {
    violations: [],
    stale: [exception],
  });
});

test("R5.2 同文件新增一处不在台账里的违规仍然报红", () => {
  const exception = defaultException(item);
  const added = { ...item, symbol: ":deep(.el- x2)" };
  const result = splitByBaseline([item, added], [exception]);
  assert.deepEqual(result.violations, [added]);
  assert.deepEqual(result.stale, []);
});

import { describe, expect, test } from "bun:test";

import {
  isJsonObject,
  parseJsonText,
  stripJsonDirectives,
} from "../src/index.ts";

/**
 * 这些断言针对的是**迁移后的行为等价**，不是 happy path：
 *
 * 1. `parseJsonText` 失败必须抛错并保留 `cause`——运行时 CRUD 靠它区分「登记损坏」与「参数非法」，
 *    宽松地回退原串会让损坏的登记静默变成合法资源；
 * 2. `stripJsonDirectives` 必须递归到数组元素与嵌套对象——只剥第一层会让子表列把渲染态写进库；
 * 3. `isJsonObject` 必须排除 `null` 与数组——`typeof null === 'object'` 是很常见的漏判。
 */
describe("parseJsonText", () => {
  test("解析合法 JSON 文本", () => {
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText("[1,2]")).toEqual([1, 2]);
    expect(parseJsonText('"text"')).toBe("text");
    expect(parseJsonText("null")).toBeNull();
  });

  test("非法 JSON 抛错并保留 cause", () => {
    let caught: unknown;
    try {
      parseJsonText("{a:1}");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe("JSON 数据格式非法");
    expect((caught as Error).cause).toBeInstanceOf(SyntaxError);
  });

  test("空串同样视为非法", () => {
    expect(() => parseJsonText("")).toThrow("JSON 数据格式非法");
  });
});

describe("stripJsonDirectives", () => {
  test("剥离顶层 $ 开头的键", () => {
    expect(stripJsonDirectives({ $index: 0, name: "设备" })).toEqual({
      name: "设备",
    });
  });

  test("递归剥离数组元素与嵌套对象", () => {
    const input = {
      $cellEdit: true,
      columns: [{ $id: "c1", prop: "label", nested: { $id: "n1", value: 1 } }],
    };
    expect(stripJsonDirectives(input)).toEqual({
      columns: [{ prop: "label", nested: { value: 1 } }],
    });
  });

  test("不修改入参", () => {
    const input = { $index: 3, name: "保留" };
    stripJsonDirectives(input);
    expect(input).toEqual({ $index: 3, name: "保留" });
  });

  test("原始值与数组原样返回", () => {
    expect(stripJsonDirectives("text")).toBe("text");
    expect(stripJsonDirectives(3)).toBe(3);
    expect(stripJsonDirectives(null)).toBeNull();
    expect(stripJsonDirectives([1, "a"])).toEqual([1, "a"]);
  });

  test("只剥前缀 $ 的键，中间含 $ 的键保留", () => {
    expect(stripJsonDirectives({ a$b: 1, $c: 2 })).toEqual({ a$b: 1 });
  });
});

describe("isJsonObject", () => {
  test("普通对象与无原型对象为真", () => {
    expect(isJsonObject({})).toBe(true);
    expect(isJsonObject({ a: 1 })).toBe(true);
    expect(isJsonObject(Object.create(null))).toBe(true);
  });

  test("null、数组与原始值为假", () => {
    expect(isJsonObject(null)).toBe(false);
    expect(isJsonObject([])).toBe(false);
    expect(isJsonObject([{}])).toBe(false);
    expect(isJsonObject("x")).toBe(false);
    expect(isJsonObject(0)).toBe(false);
    expect(isJsonObject(undefined)).toBe(false);
  });
});

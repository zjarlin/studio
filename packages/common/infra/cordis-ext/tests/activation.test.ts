import { beforeEach, describe, expect, test } from "bun:test";
import {
  ActivateWith,
  ConditionalOnProperty,
  ConditionalOnRole,
  ConditionalOnSession,
  Profile,
  activationOf,
  evaluateActivation,
  evaluateBuildTimeActivation,
  explainActivation,
  type ActivationContext,
} from "../frontend/index.ts";

const context = (patch: ActivationContext = {}): ActivationContext => ({
  ...patch,
});

describe("声明式激活条件", () => {
  test("@Profile 就是 if (activate === dev) —— dev 装、prod 不装", () => {
    @Profile("development")
    class DevOnly {}

    expect(
      evaluateActivation(
        activationOf(DevOnly),
        context({ profile: "development" }),
      ),
    ).toBe(true);
    expect(
      evaluateActivation(
        activationOf(DevOnly),
        context({ profile: "production" }),
      ),
    ).toBe(false);
    // 未知档位一律不激活：宁可少装，也不要在不清楚的产物里打开排障工具。
    expect(evaluateActivation(activationOf(DevOnly), context())).toBe(false);
  });

  test("多档位任一命中即可", () => {
    @Profile("development", "test")
    class DevAndTest {}

    expect(
      evaluateActivation(
        activationOf(DevAndTest),
        context({ profile: "test" }),
      ),
    ).toBe(true);
    expect(
      evaluateActivation(
        activationOf(DevAndTest),
        context({ profile: "production" }),
      ),
    ).toBe(false);
  });

  test("@ConditionalOnProperty 读点号路径，缺配置默认不通过", () => {
    @ConditionalOnProperty("devtools.enabled")
    class Configured {}

    const on = context({ config: { devtools: { enabled: true } } });
    const off = context({ config: { devtools: { enabled: false } } });
    expect(evaluateActivation(activationOf(Configured), on)).toBe(true);
    expect(evaluateActivation(activationOf(Configured), off)).toBe(false);
    expect(evaluateActivation(activationOf(Configured), context())).toBe(false);
  });

  test("havingValue 按字符串比较；matchIfMissing 决定缺配置时放行", () => {
    @ConditionalOnProperty("mode", { havingValue: "simple" })
    class SimpleMode {}

    expect(
      evaluateActivation(
        activationOf(SimpleMode),
        context({ config: { mode: "simple" } }),
      ),
    ).toBe(true);
    expect(
      evaluateActivation(
        activationOf(SimpleMode),
        context({ config: { mode: "rich" } }),
      ),
    ).toBe(false);

    @ConditionalOnProperty("missing.key", { matchIfMissing: true })
    class MatchMissing {}
    expect(evaluateActivation(activationOf(MatchMissing), context())).toBe(
      true,
    );
  });

  test("@ConditionalOnRole 需要任一角色，super_admin 通配", () => {
    @ConditionalOnRole("ops", "auditor")
    class OpsOnly {}

    expect(
      evaluateActivation(activationOf(OpsOnly), context({ roles: ["ops"] })),
    ).toBe(true);
    expect(
      evaluateActivation(
        activationOf(OpsOnly),
        context({ roles: ["super_admin"] }),
      ),
    ).toBe(true);
    expect(
      evaluateActivation(activationOf(OpsOnly), context({ roles: ["guest"] })),
    ).toBe(false);
  });

  test("rolesFromConfig 未下发时回落 defaultRoles；下发空数组表示不限", () => {
    const spec = {
      rolesFromConfig: "devtools.roles",
      defaultRoles: ["super_admin"],
    };

    expect(evaluateActivation(spec, context({ roles: ["super_admin"] }))).toBe(
      true,
    );
    expect(evaluateActivation(spec, context({ roles: ["dev"] }))).toBe(false);
    // 管理员显式下发 ["dev"] 后，dev 角色也能看。
    expect(
      evaluateActivation(
        spec,
        context({
          roles: ["dev"],
          config: { devtools: { roles: ["dev"] } },
        }),
      ),
    ).toBe(true);
    // 空数组 = 明确「不限角色」，但会话条件仍然生效。
    expect(
      evaluateActivation(
        spec,
        context({ roles: ["anyone"], config: { devtools: { roles: [] } } }),
      ),
    ).toBe(true);
  });

  test("@ConditionalOnSession 没有会话就不装；演示模式按平台惯例放行", () => {
    @ConditionalOnSession()
    @ConditionalOnRole("super_admin")
    class SessionOnly {}

    const spec = activationOf(SessionOnly);
    expect(evaluateActivation(spec, context({ roles: ["super_admin"] }))).toBe(
      true,
    );
    expect(evaluateActivation(spec, context())).toBe(false);
    // 演示数据没有真实令牌与角色，硬拦会让本地排查不可用。
    expect(evaluateActivation(spec, context({ demo: true }))).toBe(true);
  });

  test("多个注解是 AND，且合成一份 spec", () => {
    @Profile("production")
    @ConditionalOnProperty("devtools.enabled", { matchIfMissing: true })
    @ConditionalOnRole("super_admin")
    class ProdAdmin {}

    const spec = activationOf(ProdAdmin);
    expect(spec.profiles).toEqual(["production"]);
    expect(spec.properties?.map((item) => item.name)).toEqual([
      "devtools.enabled",
    ]);
    expect(spec.roles).toEqual(["super_admin"]);
    expect(
      evaluateActivation(
        spec,
        context({ profile: "production", roles: ["super_admin"] }),
      ),
    ).toBe(true);
    expect(
      evaluateActivation(
        spec,
        context({ profile: "development", roles: ["super_admin"] }),
      ),
    ).toBe(false);
  });

  test("排序期只按档位剪枝，不会因为「还没有会话」误删插件", () => {
    @ActivateWith({ roles: ["super_admin"], requiresSession: true })
    @Profile("production")
    class ProdSuperAdmin {}

    const spec = activationOf(ProdSuperAdmin);
    // 排序发生在登录之前：完整条件会失败……
    expect(evaluateActivation(spec, context({ profile: "production" }))).toBe(
      false,
    );
    // ……但构建期条件仍应放行，登录后才有机会被装。
    expect(
      evaluateBuildTimeActivation(spec, context({ profile: "production" })),
    ).toBe(true);
    expect(
      evaluateBuildTimeActivation(spec, context({ profile: "development" })),
    ).toBe(false);
  });

  test("不满足时给出可读原因，替代 ConditionEvaluationReport", () => {
    const spec = {
      profiles: ["production"],
      rolesFromConfig: "devtools.roles",
      defaultRoles: ["super_admin"],
    };
    expect(
      explainActivation(spec, context({ profile: "development" })).reason,
    ).toContain("档位不匹配");
    expect(
      explainActivation(spec, context({ profile: "production" })).reason,
    ).toContain("角色不匹配");
    expect(
      explainActivation(
        spec,
        context({ profile: "production", roles: ["super_admin"] }),
      ).active,
    ).toBe(true);
  });

  test("只写 rolesFromConfig 而不给 defaultRoles 时，未配置即不限角色", () => {
    // 这是刻意语义：该写法表示「角色完全由运行期配置决定」，管理员没配就等于没要求。
    // 需要安全默认值的场景必须显式给 defaultRoles（devtools 就是这么写的）。
    const spec = { rolesFromConfig: "devtools.roles" };
    expect(evaluateActivation(spec, context({ roles: ["guest"] }))).toBe(true);
    expect(
      evaluateActivation(
        spec,
        context({
          roles: ["guest"],
          config: { devtools: { roles: ["super_admin"] } },
        }),
      ),
    ).toBe(false);
  });
});

describe("激活环境来源", () => {
  beforeEach(async () => {
    const { resetActivationContext } = await import("../frontend/index.ts");
    resetActivationContext();
  });

  test("惰性来源每次现读，登录后拿到角色不需要重新发布", async () => {
    const { registerActivationSource, activationContext } = await import(
      "../frontend/index.ts"
    );
    let roles: string[] = [];
    registerActivationSource("test/session", () => ({ roles }));

    expect(activationContext().roles).toEqual([]);
    roles = ["super_admin"];
    expect(activationContext().roles).toEqual(["super_admin"]);
  });

  test("静态快照优先于动态来源，且不同来源的键互补", async () => {
    const {
      registerActivationSource,
      publishActivationContext,
      activationContext,
    } = await import("../frontend/index.ts");
    publishActivationContext({ profile: "production" });
    registerActivationSource("test/config", () => ({
      config: { devtools: { enabled: true } },
    }));

    const merged = activationContext();
    expect(merged.profile).toBe("production");
    expect(merged.config).toEqual({ devtools: { enabled: true } });
  });
});

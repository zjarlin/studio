import "reflect-metadata";

/**
 * 激活条件的求值环境；对应 Spring 的 `Environment`。
 *
 * 分成「构建期已知」与「运行期已知」两段，是因为前端没有 `application.yml`：
 *
 * - `profile` 来自 Vite 的 `import.meta.env.MODE`，构建时就被**常量折叠**进产物。
 *   这正是 `if (activate === 'dev') true else false` 想要的东西，也是唯一能在
 *   「插件还没 apply」时就求值的条件。
 * - `config` / `roles` 来自后端下发（`infra_config` 的 `category='ui'`）与登录会话，
 *   **只有登录之后才存在**。要求它们在排序期就可用，等于要求构建期预知运行期配置。
 *
 * 因此 `profiles` 在排序期就能剪枝，`properties` / `roles` / `requiresSession` 必须在
 * `apply()` 前用真实上下文再求值一次。两者共用同一份声明，不存在第二份判断逻辑。
 */
export interface ActivationContext {
  /** 构建/运行档位：`development` | `production`（Vite `import.meta.env.MODE`）。 */
  readonly profile?: string;
  /** 运行期配置；按点号路径查找，如 `devtools.enabled`。 */
  readonly config?: Readonly<Record<string, unknown>>;
  /** 当前会话角色；未登录时省略。 */
  readonly roles?: readonly string[];
  /** 演示数据模式：没有真实会话，按平台惯例整体放行。 */
  readonly demo?: boolean;
}

/** 一条 `@ConditionalOnProperty` 条件。 */
export interface PropertyCondition {
  /** 点号路径，如 `devtools.enabled`。 */
  readonly name: string;
  /** 期望值（字符串比较）。省略时按 `Boolean(value)` 判定。 */
  readonly havingValue?: unknown;
  /** 配置项缺失时是否视为通过；默认 `false`（缺配置即不激活）。 */
  readonly matchIfMissing?: boolean;
}

/**
 * 一个插件/组件声明的全部激活条件，**全部是 AND**。
 *
 * OR 只出现在「演示模式绕过会话与角色」这一条上（`demoBypassesSession`），
 * 因为那是平台既有惯例：演示数据没有真实令牌，硬拦会让本地排查完全不可用。
 */
export interface ActivationSpec {
  /** 命中任一档位即激活；省略表示不限制档位。 */
  readonly profiles?: readonly string[];
  readonly properties?: readonly PropertyCondition[];
  /** 需要任一角色；`super_admin` 是通配。 */
  readonly roles?: readonly string[];
  /** 角色清单改由配置给出（如 `devtools.roles`），显式写死的 `roles` 仍然 AND 叠加。 */
  readonly rolesFromConfig?: string;
  /** `rolesFromConfig` 缺失或为空时回落的角色；省略表示此时不限制角色。 */
  readonly defaultRoles?: readonly string[];
  /** 必须有已登录会话（等价于「有 accessToken」）。 */
  readonly requiresSession?: boolean;
  /** 演示模式是否绕过会话与角色检查；默认 `true`，与权限端口一致。 */
  readonly demoBypassesSession?: boolean;
  /** 必须处于演示模式（`true`）或必须不处于（`false`）；省略表示不限制。 */
  readonly demo?: boolean;
  /** 兜底：需要更复杂判断时写函数，仍在同一次求值里，不复制到调用方。 */
  readonly when?: (context: ActivationContext) => boolean;
}

/** 条件元数据的键；同一份声明被子类继承时按原型链查找。 */
export const ACTIVATION_METADATA = Symbol.for("zjarlin.di.activation");

const EMPTY: ActivationSpec = Object.freeze({});

/** 读一个类上已声明的激活条件；没有声明时返回空条件（= 总是激活）。 */
export function activationOf(target: object | Function): ActivationSpec {
  return (
    (Reflect.getMetadata(ACTIVATION_METADATA, target) as
      | ActivationSpec
      | undefined) ?? EMPTY
  );
}

/** 求值结果；`reason` 用于诊断「为什么没装上」，替代 Spring 的 ConditionEvaluationReport。 */
export interface ActivationResult {
  readonly active: boolean;
  readonly reason?: string;
}

const INACTIVE = (reason: string): ActivationResult => ({
  active: false,
  reason,
});
const ACTIVE: ActivationResult = { active: true };

/** 按点号路径读配置；任何一段不是对象就当作缺失。 */
function readPath(source: ActivationContext["config"], path: string): unknown {
  if (!source) return undefined;
  let current: unknown = source;
  for (const key of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function sameValue(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return (
      actual.length === expected.length &&
      actual.every((item, index) => sameValue(item, expected[index]))
    );
  }
  return String(actual) === String(expected);
}

/**
 * 汇总一份条件要求全部角色。
 *
 * 三段的优先级是「写死的 `roles` → 配置给的角色 → 缺配置时的默认角色」：
 * 配置里给了空数组视为**明确不限角色**（管理员可以借此放开）；
 * 配置缺失时才回落到 `defaultRoles`，否则 `devtools.roles` 没下发就等于谁都不给看。
 */
function requiredRoles(
  spec: ActivationSpec,
  context: ActivationContext,
): string[] {
  const explicit = spec.roles ?? [];
  if (!spec.rolesFromConfig) return [...explicit];
  const configured = readPath(context.config, spec.rolesFromConfig);
  if (Array.isArray(configured))
    return [...explicit, ...configured.map((role) => String(role))];
  return [...explicit, ...(spec.defaultRoles ?? [])];
}

/**
 * 求值一份激活条件，并给出**第一处**不满足的原因。
 *
 * 顺序固定为「档位 → 配置 → 会话 → 角色 → 演示 → 兜底函数」：越早失败的越接近
 * 「构建期就知道」的一端，症状也越好解释（`profile=production` 与「角色不对」
 * 是两类完全不同的排查方向）。
 */
export function explainActivation(
  spec: ActivationSpec,
  context: ActivationContext,
): ActivationResult {
  const { profiles } = spec;
  if (
    profiles?.length &&
    (!context.profile || !profiles.includes(context.profile))
  ) {
    return INACTIVE(
      `档位不匹配：需要 ${profiles.join(" | ")}，当前 ${context.profile ?? "未知"}`,
    );
  }

  for (const condition of spec.properties ?? []) {
    const value = readPath(context.config, condition.name);
    if (value === undefined) {
      if (condition.matchIfMissing === true) continue;
      return INACTIVE(`缺少配置 ${condition.name}`);
    }
    const passes =
      condition.havingValue === undefined
        ? Boolean(value)
        : sameValue(value, condition.havingValue);
    if (!passes) {
      return INACTIVE(`配置 ${condition.name} 不匹配：当前 ${String(value)}`);
    }
  }

  if (spec.demo !== undefined && Boolean(context.demo) !== spec.demo) {
    return INACTIVE(`演示模式不匹配：需要 demo=${spec.demo}`);
  }

  // 演示模式按平台惯例绕过「必须有会话」与角色检查：本地排查没有真实令牌与角色。
  const bypass = Boolean(context.demo) && spec.demoBypassesSession !== false;
  if (!bypass && spec.requiresSession === true && !context.roles?.length) {
    return INACTIVE("没有登录会话");
  }
  if (!bypass) {
    const required = requiredRoles(spec, context);
    if (required.length) {
      const granted = context.roles ?? [];
      const passes =
        granted.includes("super_admin") ||
        required.some((role) => granted.includes(role));
      if (!passes) return INACTIVE(`角色不匹配：需要 ${required.join(" | ")}`);
    }
  }

  if (spec.when && !spec.when(context)) return INACTIVE("自定义条件不满足");
  return ACTIVE;
}

/**
 * 只求值**构建期可知**的那一段（档位与演示模式）。
 *
 * 排序发生在登录之前：那时的配置与角色都还没有，若按完整条件剪枝，
 * 所有「超管可见」的插件都会在排序阶段被扔掉，登录后再也不会回来。
 * 所以配序只问「这个产物里该不该有它」，`apply` 前才问「这个用户该不该装它」。
 */
export function evaluateBuildTimeActivation(
  spec: ActivationSpec,
  context: ActivationContext,
): boolean {
  const { profiles } = spec;
  if (
    profiles?.length &&
    (!context.profile || !profiles.includes(context.profile))
  )
    return false;
  if (spec.demo !== undefined && Boolean(context.demo) !== spec.demo)
    return false;
  return true;
}

/** 只要布尔结果。 */
export function evaluateActivation(
  spec: ActivationSpec,
  context: ActivationContext,
): boolean {
  return explainActivation(spec, context).active;
}

function merge(target: object, patch: ActivationSpec): void {
  const current = activationOf(target);
  const joined = <T>(
    left: readonly T[] | undefined,
    right: readonly T[] | undefined,
  ): readonly T[] | undefined => {
    const merged = [...(left ?? []), ...(right ?? [])];
    return merged.length ? merged : undefined;
  };
  Reflect.defineMetadata(
    ACTIVATION_METADATA,
    {
      ...current,
      ...patch,
      ...(Object.fromEntries(
        Object.entries({
          profiles: joined(current.profiles, patch.profiles),
          properties: joined(current.properties, patch.properties),
          roles: joined(current.roles, patch.roles),
        }).filter(([, value]) => value !== undefined),
      ) as ActivationSpec),
    },
    target,
  );
}

/**
 * 声明「只在指定档位生效」——就是 `if (activate === 'dev') true else false`。
 *
 * `profile` 取 Vite 的 `import.meta.env.MODE`：dev server 下是 `development`，
 * `vite build` 下是 `production`。写在注解里，产物里只剩一次比较，
 * 不需要宿主为每个环境各写一份装配文件。
 */
export function Profile(...profiles: string[]): ClassDecorator {
  return (target) => merge(target, { profiles });
}

/** 声明「配置项满足条件才生效」；`@ConditionalOnProperty` 的等价物。 */
export function ConditionalOnProperty(
  name: string,
  options: { havingValue?: unknown; matchIfMissing?: boolean } = {},
): ClassDecorator {
  return (target) =>
    merge(target, {
      properties: [
        {
          name,
          ...(options.havingValue === undefined
            ? {}
            : { havingValue: options.havingValue }),
          ...(options.matchIfMissing === undefined
            ? {}
            : { matchIfMissing: options.matchIfMissing }),
        },
      ],
    });
}

/** 声明「需要任一角色」，`super_admin` 通配。 */
export function ConditionalOnRole(...roles: string[]): ClassDecorator {
  return (target) => merge(target, { roles });
}

/** 声明「必须有登录会话」。 */
export function ConditionalOnSession(): ClassDecorator {
  return (target) => merge(target, { requiresSession: true });
}

/** 声明「只在演示模式下（或只在不处于演示模式时）生效」。 */
export function ConditionalOnDemo(then: boolean = true): ClassDecorator {
  return (target) => merge(target, { demo: then });
}

/** 用一份完整声明激活；复杂组合（如「配置给的角色清单」）走这里，仍只声明一次。 */
export function ActivateWith(spec: ActivationSpec): ClassDecorator {
  return (target) => merge(target, spec);
}

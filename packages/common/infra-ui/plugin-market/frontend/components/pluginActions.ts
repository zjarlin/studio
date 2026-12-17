import type {
  PluginCardAction,
  PluginMarketRecord,
} from "../index.ts";

/**
 * 卡片与知识图谱共用的动作判据。
 *
 * 只有 `builtIn` 锁死：它们是宿主开机接线，卸掉就是坏状态；`defaultEnabled` 是
 * “默认装上但可以关掉”的插件，必须能显示红色卸载按钮。
 */
export function isLockedPlugin(
  record: Pick<PluginMarketRecord, "manifest">,
): boolean {
  return record.manifest.builtIn === true;
}

/** 当前条目该显示哪一种互斥动作。 */
export function pluginActionOf(
  record: Pick<PluginMarketRecord, "manifest" | "state">,
  busy: string | null,
): PluginCardAction {
  if (isLockedPlugin(record)) return "locked";
  if (
    record.state === "installing" ||
    record.state === "checking" ||
    busy === record.manifest.id
  ) {
    return "busy";
  }
  return record.state === "installed" ? "uninstall" : "install";
}

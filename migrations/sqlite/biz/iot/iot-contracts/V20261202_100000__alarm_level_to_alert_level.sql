-- 告警级别值域统一到 iot_alert_level 字典（1 提示 INFO / 3 警告 WARN / 5 错误 ERROR）。
-- SQLite 桌面库版本，语义与 PG V20261202_100000 完全一致。
--
-- 历史来源：规则引擎 DSL 写 NORMAL/WARN/ERROR/FATAL，画面位号写 HI/HIHI/LO/LOLO/ALARM。
-- 新写入由 shared normalizeAlertLevel 保证只落 1/3/5；本迁移只清洗已落库记录。
-- 规则草稿 / 已发布版本里的旧 DSL 不动：编辑器打开时归一，运行时写入前也会归一。
-- 幂等：只更新取值属于历史集合的行，重复执行无副作用。

UPDATE iot_fault_alarm
SET alarm_level = CASE UPPER(alarm_level)
    WHEN 'NORMAL' THEN '1'
    WHEN 'INFO' THEN '1'
    WHEN 'WARN' THEN '3'
    WHEN 'WARNING' THEN '3'
    WHEN 'ALARM' THEN '3'
    WHEN 'HI' THEN '3'
    WHEN 'LO' THEN '3'
    WHEN 'ERROR' THEN '5'
    WHEN 'SERIOUS' THEN '5'
    WHEN 'CRITICAL' THEN '5'
    WHEN 'FATAL' THEN '5'
    WHEN 'HIHI' THEN '5'
    WHEN 'LOLO' THEN '5'
    ELSE alarm_level
  END
WHERE alarm_level IS NOT NULL
  AND UPPER(alarm_level) IN (
    'NORMAL', 'INFO', 'WARN', 'WARNING', 'ALARM', 'HI', 'LO',
    'ERROR', 'SERIOUS', 'CRITICAL', 'FATAL', 'HIHI', 'LOLO'
  );

-- 修订内置图元：2 条（orp-meter、multi-disc-screw-press）。
--
-- 来源：冻结夹具 + `scripts/scada-symbols/seed-format.mjs` 的 `REVISION_BATCHES` 声明式差量。
-- 生成：scripts/scada-symbols/build-seed-migrations.mjs —— 不要手改本文件。
--
-- 为什么不是直接改夹具：这些图元已经随批 1 / 批 4 的迁移上线，`flyway_schema_history` 在册，
-- 改夹具会让那两份迁移与夹具永久不一致（校验器立刻报红），而 Flyway 的 checksum 也不允许回改。
-- 所以缺陷只能由新迁移 `UPDATE` 修：内容、摘要、字节数全部由夹具重新派生，不手抄几何。
--
-- 幂等与安全：
--   * 只改「种下后没人动过」的行（`revision = 1` 且 content 仍等于种子原文）；
--   * 库里已被业务改过的行（revision > 1 或内容不同）一律跳过，不覆盖用户改动；
--   * 每条修订补一条 `UPDATE` 历史（历史 id 用 6815111700000090xx 段，避开所有资产 id 区间），
--     重跑时 UPDATE 已经不再命中（revision 已是 2），历史也不会重复写。
-- PostgreSQL 侧 content 为 jsonb：比对用 `content = base::jsonb`（jsonb 相等是语义相等，不受键序影响），
-- 写入同样走 jsonb，因此「种子写进去的那一份」与「修订时比对的这一份」是同一套规范化结果。
DO $industrial_symbols_revision$
DECLARE
    item RECORD;
    updated_rows INTEGER;
BEGIN
    FOR item IN
        SELECT * FROM (VALUES
            (0, 'orp-meter', 'ORP 计', '3ec9e79a698a6acf', 651, $s${"category":"instruments","width":128,"height":128,"parts":[{"id":"body","d":"M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"ring","d":"M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z","fill":"none","stroke":"muted","strokeWidth":2},{"id":"name","text":"ORP","x":64,"y":68,"fontSize":19,"fill":"outline"},{"id":"probe","d":"M 60 100 H 68 V 112 L 64 120 L 60 112 Z","fill":"accentDim","stroke":"accent","strokeWidth":2},{"id":"cable","d":"M 64 20 V 8","fill":"none","stroke":"accent","strokeWidth":2}],"ports":[{"id":"tap","x":64,"y":120,"direction":"both"}],"signals":["value","alarm"]}$s$, $s${"category":"instruments","width":128,"height":128,"parts":[{"id":"body","d":"M 104 60 A 40 40 0 1 1 24 60 A 40 40 0 1 1 104 60 Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"ring","d":"M 96 60 A 32 32 0 1 1 32 60 A 32 32 0 1 1 96 60 Z","fill":"none","stroke":"muted","strokeWidth":2},{"id":"name","text":"ORP","x":64,"y":67,"fontSize":19,"fill":"outline"},{"id":"probe","d":"M 60 100 H 68 V 112 L 64 120 L 60 112 Z","fill":"accentDim","stroke":"accent","strokeWidth":2},{"id":"cable","d":"M 64 20 V 8","fill":"none","stroke":"accent","strokeWidth":2}],"ports":[{"id":"tap","x":64,"y":120,"direction":"both"}],"signals":["value","alarm"]}$s$, 681511170000009001),
            (1, 'multi-disc-screw-press', '多盘式叠螺脱水机', '747c7632d2e01f85', 1165, $s${"category":"machines","width":128,"height":128,"equipmentType":"scraper","parts":[{"id":"s0","d":"M22 18L106 52L106 82L22 116Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"s1","d":"M22 67L106 67","fill":"none","stroke":"outline","strokeWidth":3},{"id":"s2","d":"M30 20L30 114M38 24L38 110M46 28L46 106M54 32L54 102M62 36L62 98M70 40L70 94M78 44L78 90M86 48L86 86M94 52L94 82M102 56L102 78","fill":"none","stroke":"muted","strokeWidth":2},{"id":"s3","d":"M30 60Q42 70 54 58Q66 46 78 58Q90 70 102 60","fill":"none","stroke":"accent","strokeWidth":3},{"id":"s4","d":"M14 4L46 4L46 22L14 22Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"s5","d":"M14 4L46 4L46 22L14 22Z","fill":"none","stroke":"outline","strokeWidth":2},{"id":"s6","d":"M24 122L24 118","fill":"none","stroke":"outline","strokeWidth":3},{"id":"s7","d":"M100 86L118 86L118 100L100 100Z","fill":"body","stroke":"outline","strokeWidth":2}],"ports":[{"id":"in","x":56,"y":6,"direction":"in","medium":"sludge"},{"id":"out","x":116,"y":94,"direction":"out","medium":"cake"},{"id":"filtrate","x":26,"y":122,"direction":"out","medium":"water"}],"signals":["running","torque","alarm"]}$s$, $s${"category":"machines","width":128,"height":128,"equipmentType":"scraper","parts":[{"id":"s0","d":"M22 18L106 52L106 82L22 116Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"s1","d":"M22 67L106 67","fill":"none","stroke":"outline","strokeWidth":3},{"id":"s2","d":"M30 20L30 114M38 24L38 110M46 28L46 106M54 32L54 102M62 36L62 98M70 40L70 94M78 44L78 90M86 48L86 86M94 52L94 82M102 56L102 78","fill":"none","stroke":"muted","strokeWidth":2},{"id":"s3","d":"M30 60Q42 70 54 58Q66 46 78 58Q90 70 102 60","fill":"none","stroke":"accent","strokeWidth":3},{"id":"s4","d":"M14 4L46 4L46 22L14 22Z","fill":"body","stroke":"outline","strokeWidth":2},{"id":"s5","d":"M14 4L46 4L46 22L14 22Z","fill":"none","stroke":"outline","strokeWidth":2},{"id":"s6","d":"M24 122L24 118","fill":"none","stroke":"outline","strokeWidth":3},{"id":"s7","d":"M100 86L118 86L118 100L100 100Z","fill":"body","stroke":"outline","strokeWidth":2}],"ports":[{"id":"in","x":56,"y":6,"direction":"in","medium":"sludge"},{"id":"out","x":116,"y":94,"direction":"out","medium":"cake"},{"id":"filtrate","x":26,"y":122,"direction":"out","medium":"water"}],"signals":["running","torque","alarm"]}$s$, 681511170000009003)
        ) AS t(ord, code, name, digest, bytes, content, base_content, history_id)
    LOOP
        UPDATE iot_scada_asset
           SET name = item.name,
               content = item.content::jsonb,
               revision = revision + 1,
               update_time = CURRENT_TIMESTAMP
         WHERE kind = 'SYMBOL' AND deleted = 0
           AND code = item.code
           AND revision = 1
           AND content = item.base_content::jsonb;
        GET DIAGNOSTICS updated_rows = ROW_COUNT;

        IF updated_rows = 1 THEN
            INSERT INTO iot_scada_asset_change(
                id, asset_id, tenant_id, code, name, kind, action, revision,
                operator_id, changed_at, digest, content_bytes, content_snapshot
            )
            SELECT
                item.history_id, asset.id, asset.tenant_id, item.code, item.name, 'SYMBOL', 'UPDATE',
                asset.revision, NULL, CURRENT_TIMESTAMP, item.digest, item.bytes, item.content
            FROM iot_scada_asset asset
            WHERE asset.kind = 'SYMBOL' AND asset.deleted = 0 AND asset.code = item.code
            ON CONFLICT DO NOTHING;
        END IF;
    END LOOP;
END
$industrial_symbols_revision$;

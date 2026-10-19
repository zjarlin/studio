-- 统一 IoT 图身份为雪花 id，并把 iot_node_link 全量迁移到 base_node_relation。
-- 必须在原库备份恢复的克隆库演练；本迁移不改写 iot_device/iot_product 等资产主键，
-- 只重写图身份（iot_node）及其引用列。

-- 1. iot_node 增加雪花图身份列。用序列发号，避免与既有资产主键（小整数）冲突。
CREATE SEQUENCE IF NOT EXISTS iot_node_snowflake_seq START WITH 1000000000000000 INCREMENT BY 1;
ALTER TABLE iot_node ADD COLUMN IF NOT EXISTS node_id BIGINT;
UPDATE iot_node SET node_id = nextval('iot_node_snowflake_seq') WHERE node_id IS NULL;
ALTER TABLE iot_node ALTER COLUMN node_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_node_node_id ON iot_node(node_id);

-- 2. base_node_relation 复用为唯一关系边表：补 slot/sort，供装配边承载。
CREATE TABLE IF NOT EXISTS base_node_relation (
    id BIGINT NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT now(),
    update_time TIMESTAMP,
    graph_id BIGINT,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id BIGINT NOT NULL,
    to_node_id BIGINT NOT NULL,
    relation TEXT,
    CONSTRAINT pk_base_node_relation PRIMARY KEY (id)
);
CREATE SEQUENCE IF NOT EXISTS base_node_relation_snowflake_seq START WITH 1000000000000000 INCREMENT BY 1;
ALTER TABLE base_node_relation ALTER COLUMN id SET DEFAULT nextval('base_node_relation_snowflake_seq');
ALTER TABLE base_node_relation ALTER COLUMN create_time SET DEFAULT now();
ALTER TABLE base_node_relation ADD COLUMN IF NOT EXISTS slot TEXT NOT NULL DEFAULT '';
ALTER TABLE base_node_relation ADD COLUMN IF NOT EXISTS sort INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_base_node_relation_edge
    ON base_node_relation(from_node_id, to_node_id, relation, slot);
CREATE INDEX IF NOT EXISTS idx_base_node_relation_target
    ON base_node_relation(to_node_id, relation);

-- 3. 既有拓扑边（原按资产 id 存放）重映射到 node_id。端点无法唯一解析的边丢弃。
DO $$
DECLARE r RECORD; f BIGINT; t BIGINT;
BEGIN
    FOR r IN SELECT * FROM base_node_relation WHERE relation IN ('inclusion','contains') LOOP
        IF r.relation = 'inclusion' THEN
            SELECT node_id INTO f FROM iot_node WHERE source_type='iot_device' AND source_id=r.from_node_id;
            SELECT node_id INTO t FROM iot_node WHERE source_type='iot_device' AND source_id=r.to_node_id;
        ELSE
            SELECT node_id INTO f FROM iot_node WHERE kind IN ('GROUP','PROJECT') AND source_id=r.from_node_id LIMIT 1;
            SELECT node_id INTO t FROM iot_node WHERE kind IN ('GROUP','PROJECT') AND source_id=r.to_node_id LIMIT 1;
        END IF;
        IF f IS NOT NULL AND t IS NOT NULL AND f <> t THEN
            UPDATE base_node_relation SET from_node_id=f, to_node_id=t WHERE id=r.id;
        ELSE
            DELETE FROM base_node_relation WHERE id=r.id;
        END IF;
    END LOOP;
END $$;

-- 4. 视图先移除，避免列类型变更时被依赖阻塞。
DROP VIEW IF EXISTS iot_asset_relation;
DROP VIEW IF EXISTS iot_device_product_link;
DROP VIEW IF EXISTS iot_group;

-- 5. iot_node_link 全量迁入 base_node_relation（用负号错开既有拓扑边 id）。
INSERT INTO base_node_relation(id,create_time,graph_id,graph_version,from_node_id,to_node_id,relation,slot,sort)
SELECT nextval('base_node_relation_snowflake_seq'), l.created_at, NULL, 1, f.node_id, t.node_id, l.relation, l.slot, l.sort
FROM (SELECT row_number() OVER () AS row_number, * FROM iot_node_link) l
JOIN iot_node f ON f.id = l.from_node_id
JOIN iot_node t ON t.id = l.to_node_id
WHERE f.node_id <> t.node_id
ON CONFLICT (id) DO NOTHING;

DROP TABLE iot_node_link;

-- 6. 删除所有指向 iot_node(id) 的外键，随后统一把引用列改成 node_id(BIGINT)。
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conrelid::regclass AS tbl, conname
        FROM pg_constraint p
        JOIN pg_class rel ON rel.oid = p.conrelid
        WHERE p.contype='f'
          AND p.confrelid IN (
              'iot_node'::regclass,
              'iot_connection'::regclass,
              'iot_interaction_instance'::regclass,
              'iot_interaction_binding'::regclass
          )
          AND NOT EXISTS (
              SELECT 1 FROM pg_inherits i WHERE i.inhrelid = p.conrelid
          )
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', c.tbl, c.conname);
    END LOOP;
END $$;

-- 7. 逐表把图引用列由 UUID 换成 node_id。同一张表一次扫描并转换全部列，
-- 避免遥测分区表因 property_id/device_node_id 两次全量更新而重复读写。
-- 模型文档平时不可更新；这里仅为主键维护临时停用约束，完成列替换后立即恢复。
ALTER TABLE iot_model_document DISABLE TRIGGER trg_iot_model_immutable;
DO $$
DECLARE
    r RECORD;
    col TEXT;
    new_columns TEXT;
    new_values TEXT;
    from_tables TEXT;
    join_conditions TEXT;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('iot_model_document', ARRAY['id']::TEXT[]),
            ('iot_component_instance', ARRAY['id']::TEXT[]),
            ('iot_connection', ARRAY['id']::TEXT[]),
            ('iot_interaction_instance', ARRAY['id']::TEXT[]),
            ('iot_interaction_binding', ARRAY['id']::TEXT[]),
            ('iot_assembly_state', ARRAY['owner_id']::TEXT[]),
            ('iot_operation', ARRAY['device_node_id']::TEXT[]),
            ('iot_observed_event', ARRAY['device_node_id']::TEXT[]),
            ('iot_aggregate_telemetry', ARRAY['property_id', 'device_node_id']::TEXT[]),
            ('iot_aggregate_latest', ARRAY['property_id', 'device_node_id']::TEXT[]),
            ('iot_aggregate_collection_state', ARRAY['device_node_id']::TEXT[]),
            ('iot_connection_collection_state', ARRAY['device_node_id', 'connection_id']::TEXT[]),
            ('iot_simulation_session', ARRAY['owner_id', 'connection_id']::TEXT[]),
            ('iot_simulator_link', ARRAY['owner_id', 'connection_id']::TEXT[])
        ) v(tbl, cols)
    LOOP
        IF to_regclass(r.tbl) IS NULL THEN CONTINUE; END IF;
        IF EXISTS (
            SELECT 1
            FROM unnest(r.cols) requested(col)
            LEFT JOIN information_schema.columns actual
                ON actual.table_schema = current_schema()
               AND actual.table_name = r.tbl
               AND actual.column_name = requested.col
            WHERE actual.column_name IS NULL
        ) THEN CONTINUE; END IF;

        SELECT
            string_agg(format('ADD COLUMN %I_new BIGINT', requested.col), ', '),
            string_agg(format('%I_new = n%s.node_id', requested.col, requested.ordinality), ', '),
            string_agg(format('iot_node n%s', requested.ordinality), ', '),
            string_agg(format('n%s.id = x.%I', requested.ordinality, requested.col), ' AND ')
        INTO new_columns, new_values, from_tables, join_conditions
        FROM unnest(r.cols) WITH ORDINALITY requested(col, ordinality);

        EXECUTE format('ALTER TABLE %I %s', r.tbl, new_columns);
        EXECUTE format(
            'UPDATE %I x SET %s FROM %s WHERE %s',
            r.tbl, new_values, from_tables, join_conditions
        );
        FOREACH col IN ARRAY r.cols LOOP
            EXECUTE format('ALTER TABLE %I DROP COLUMN %I', r.tbl, col);
            EXECUTE format('ALTER TABLE %I RENAME COLUMN %I_new TO %I', r.tbl, col, col);
        END LOOP;
    END LOOP;
END $$;
ALTER TABLE iot_model_document ENABLE TRIGGER trg_iot_model_immutable;

-- 8. iot_node 主键切换为雪花 id，原 UUID 列退役。
ALTER TABLE iot_node DROP CONSTRAINT iot_node_pkey;
ALTER TABLE iot_node DROP COLUMN id;
ALTER TABLE iot_node RENAME COLUMN node_id TO id;
ALTER TABLE iot_node ADD CONSTRAINT iot_node_pkey PRIMARY KEY (id);
ALTER TABLE iot_node ALTER COLUMN id SET DEFAULT nextval('iot_node_snowflake_seq');

-- 8.0 操作记录主键不是图引用，单独换雪花号，保持历史记录可继续查询。
DO $$
BEGIN
    IF to_regclass('iot_operation') IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='iot_operation' AND column_name='id' AND data_type='uuid') THEN
        CREATE SEQUENCE IF NOT EXISTS iot_operation_snowflake_seq START WITH 1000000000000000 INCREMENT BY 1;
        ALTER TABLE iot_operation DROP CONSTRAINT iot_operation_pkey;
        ALTER TABLE iot_operation ADD COLUMN id_new BIGINT;
        UPDATE iot_operation SET id_new = nextval('iot_operation_snowflake_seq');
        ALTER TABLE iot_operation DROP COLUMN id;
        ALTER TABLE iot_operation RENAME COLUMN id_new TO id;
        ALTER TABLE iot_operation ADD CONSTRAINT iot_operation_pkey PRIMARY KEY (id);
        ALTER TABLE iot_operation ALTER COLUMN id SET DEFAULT nextval('iot_operation_snowflake_seq');
    END IF;
END $$;

-- 8.1 DROP COLUMN 会连带删除以该列为主键的约束，这里逐一重建。
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('iot_model_document','iot_model_document_pkey','id'),
            ('iot_component_instance','iot_component_instance_pkey','id'),
            ('iot_connection','iot_connection_pkey','id'),
            ('iot_interaction_instance','iot_interaction_instance_pkey','id'),
            ('iot_interaction_binding','iot_interaction_binding_pkey','id'),
            ('iot_assembly_state','iot_assembly_state_pkey','owner_id'),
            ('iot_aggregate_latest','iot_aggregate_latest_pkey','property_id'),
            ('iot_aggregate_collection_state','iot_aggregate_collection_state_pkey','device_node_id'),
            ('iot_connection_collection_state','iot_connection_collection_state_pkey','device_node_id,connection_id')
        ) v(tbl,con,cols)
    LOOP
        IF to_regclass(r.tbl) IS NULL THEN CONTINUE; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = r.con AND conrelid = r.tbl::regclass) THEN
            EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I PRIMARY KEY (%s)', r.tbl, r.con, r.cols);
        END IF;
    END LOOP;
END $$;

-- 8.2 操作幂等约束依赖 device_node_id，列替换后需重建。
DO $$
BEGIN
    IF to_regclass('iot_operation') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='iot_operation_device_node_id_request_key_key' AND conrelid='iot_operation'::regclass) THEN
        ALTER TABLE iot_operation ADD CONSTRAINT iot_operation_device_node_id_request_key_key UNIQUE (device_node_id, request_key);
    END IF;
END $$;

-- 9. 重新建立指向 iot_node(id) 的外键。
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('iot_model_document','id','iot_model_document_id_fkey'),
            ('iot_component_instance','id','iot_component_instance_id_fkey'),
            ('iot_connection','id','iot_connection_id_fkey'),
            ('iot_interaction_instance','id','iot_interaction_instance_id_fkey'),
            ('iot_interaction_binding','id','iot_interaction_binding_id_fkey'),
            ('iot_assembly_state','owner_id','iot_assembly_state_owner_id_fkey'),
            ('iot_operation','device_node_id','iot_operation_device_node_id_fkey'),
            ('iot_observed_event','device_node_id','iot_observed_event_device_node_id_fkey'),
            ('iot_aggregate_latest','property_id','iot_aggregate_latest_property_id_fkey'),
            ('iot_aggregate_latest','device_node_id','iot_aggregate_latest_device_node_id_fkey'),
            ('iot_aggregate_collection_state','device_node_id','iot_aggregate_collection_state_device_node_id_fkey'),
            ('iot_connection_collection_state','device_node_id','iot_connection_collection_state_device_node_id_fkey'),
            ('iot_connection_collection_state','connection_id','iot_connection_collection_state_connection_id_fkey'),
            ('iot_simulation_session','owner_id','iot_simulation_session_owner_id_fkey'),
            ('iot_simulation_session','connection_id','iot_simulation_session_connection_id_fkey'),
            ('iot_simulator_link','owner_id','iot_simulator_link_owner_id_fkey'),
            ('iot_simulator_link','connection_id','iot_simulator_link_connection_id_fkey')
        ) v(tbl,col,con)
    LOOP
        IF to_regclass(r.tbl) IS NULL THEN CONTINUE; END IF;
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES iot_node(id)', r.tbl, r.con, r.col);
    END LOOP;
END $$;

-- 10. 重建视图：统一边表 + 雪花 node id。
DO $$
BEGIN
    IF to_regclass('iot_device_category') IS NOT NULL AND to_regclass('iot_product_category') IS NOT NULL THEN
        EXECUTE $view$
CREATE OR REPLACE VIEW iot_group AS
SELECT n.id,c.name,NULL::text AS description,0 AS sort FROM iot_node n
JOIN iot_device_category c ON n.source_type='iot_device_category' AND n.source_id=c.id
UNION ALL
SELECT n.id,c.name,NULL::text,COALESCE(c.sort,0) FROM iot_node n
JOIN iot_product_category c ON n.source_type='iot_product_category' AND n.source_id=c.id
$view$;
    END IF;

    EXECUTE $view$
CREATE OR REPLACE VIEW iot_device_product_link AS
SELECT d.source_id AS device_id,p.source_id AS product_id
FROM base_node_relation l JOIN iot_node d ON d.id=l.from_node_id JOIN iot_node p ON p.id=l.to_node_id
WHERE l.relation='PRODUCT' AND d.source_type='iot_device' AND p.source_type='iot_product'
$view$;

    IF to_regclass('device_category_mapping') IS NOT NULL THEN
        EXECUTE $view$
CREATE OR REPLACE VIEW iot_asset_relation AS
SELECT from_node_id,to_node_id,relation FROM base_node_relation
UNION
SELECT c.id,d.id,'CLASSIFIES' FROM device_category_mapping m
JOIN iot_node c ON c.source_type='iot_device_category' AND c.source_id=m.iot_device_category_do_id
JOIN iot_node d ON d.source_type='iot_device' AND d.source_id=m.device_id
UNION
SELECT c.id,p.id,'CLASSIFIES' FROM iot_product source
JOIN iot_node c ON c.source_type='iot_product_category' AND c.source_id=source.category_id
JOIN iot_node p ON p.source_type='iot_product' AND p.source_id=source.id
UNION
SELECT n.id,p.id,'PROJECT' FROM (
    SELECT 'iot_device' source_type,id,project_id FROM iot_device
    UNION ALL SELECT 'iot_product',id,project_id FROM iot_product
) source JOIN iot_node n ON n.source_type=source.source_type AND n.source_id=source.id
JOIN iot_node p ON p.source_type='iot_project' AND p.source_id=source.project_id
$view$;
    END IF;
END $$;

-- 11. 产品关系视图的写入函数改写到 base_node_relation，并恢复 INSTEAD OF 触发器。
CREATE OR REPLACE FUNCTION iot_write_device_product_link() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE device_node BIGINT; product_node BIGINT; device_key BIGINT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('iot.assembly.graph',0));
    device_key := CASE WHEN TG_OP='DELETE' THEN OLD.device_id ELSE NEW.device_id END;
    SELECT id INTO STRICT device_node FROM iot_node WHERE source_type='iot_device' AND source_id=device_key FOR UPDATE;
    IF TG_OP='DELETE' THEN
        DELETE FROM base_node_relation WHERE from_node_id=device_node AND relation='PRODUCT';
    ELSE
        SELECT id INTO STRICT product_node FROM iot_node WHERE source_type='iot_product' AND source_id=NEW.product_id AND NOT archived;
        DELETE FROM base_node_relation WHERE from_node_id=device_node AND relation='PRODUCT';
        INSERT INTO base_node_relation(from_node_id,to_node_id,relation) VALUES(device_node,product_node,'PRODUCT');
    END IF;
    INSERT INTO iot_assembly_state(owner_id,revision,enabled) VALUES(device_node,1,false)
    ON CONFLICT(owner_id) DO UPDATE SET revision=iot_assembly_state.revision+1,enabled=false,updated_at=now();
    RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS trg_iot_device_product_link ON iot_device_product_link;
CREATE TRIGGER trg_iot_device_product_link INSTEAD OF INSERT OR UPDATE OR DELETE ON iot_device_product_link
FOR EACH ROW EXECUTE FUNCTION iot_write_device_product_link();

COMMENT ON COLUMN iot_node.id IS '统一图身份雪花 id；base_node_relation 与所有节点引用使用该列。';

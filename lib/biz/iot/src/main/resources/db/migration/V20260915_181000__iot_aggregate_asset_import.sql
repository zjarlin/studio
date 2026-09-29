CREATE TABLE iot_group (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    name TEXT NOT NULL,
    description TEXT,
    sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_relation_archive (
    source_id BIGINT PRIMARY KEY,
    document JSONB NOT NULL,
    reason TEXT NOT NULL
);
CREATE TABLE iot_import_note (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_type TEXT NOT NULL,
    source_id BIGINT NOT NULL,
    reason TEXT NOT NULL,
    document JSONB NOT NULL
);

INSERT INTO iot_node(kind,source_type,source_id,archived)
    SELECT 'DEVICE','iot_device',id,deleted<>0 FROM iot_device;
INSERT INTO iot_node(kind,source_type,source_id,archived)
    SELECT 'PRODUCT','iot_product',id,deleted<>0 FROM iot_product;
INSERT INTO iot_node(kind,source_type,source_id)
    SELECT 'GROUP','iot_device_category',id FROM iot_device_category;
INSERT INTO iot_node(kind,source_type,source_id)
    SELECT 'GROUP','iot_product_category',id FROM iot_product_category;
INSERT INTO iot_node(kind,source_type,source_id,archived)
    SELECT 'PROJECT','iot_project',id,deleted<>0 FROM iot_project;
INSERT INTO iot_group(id,name,sort)
    SELECT n.id,c.name,0 FROM iot_device_category c JOIN iot_node n ON n.source_type='iot_device_category' AND n.source_id=c.id
    UNION ALL
    SELECT n.id,c.name,COALESCE(c.sort,0) FROM iot_product_category c JOIN iot_node n ON n.source_type='iot_product_category' AND n.source_id=c.id;

INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
    SELECT d.id,p.id,'PRODUCT' FROM iot_device source
    JOIN iot_node d ON d.source_type='iot_device' AND d.source_id=source.id
    JOIN iot_node p ON p.source_type='iot_product' AND p.source_id=source.product_id;
INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
    SELECT c.id,d.id,'CLASSIFIES' FROM device_category_mapping m
    JOIN iot_node c ON c.source_type='iot_device_category' AND c.source_id=m.iot_device_category_do_id
    JOIN iot_node d ON d.source_type='iot_device' AND d.source_id=m.device_id ON CONFLICT DO NOTHING;
INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
    SELECT c.id,p.id,'CLASSIFIES' FROM iot_product source
    JOIN iot_node c ON c.source_type='iot_product_category' AND c.source_id=source.category_id
    JOIN iot_node p ON p.source_type='iot_product' AND p.source_id=source.id ON CONFLICT DO NOTHING;
INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
    SELECT n.id,p.id,'PROJECT' FROM (
        SELECT 'iot_device' source_type,id,project_id FROM iot_device
        UNION ALL SELECT 'iot_product',id,project_id FROM iot_product
    ) source JOIN iot_node n ON n.source_type=source.source_type AND n.source_id=source.id
    JOIN iot_node p ON p.source_type='iot_project' AND p.source_id=source.project_id ON CONFLICT DO NOTHING;

-- Only relationships whose original semantics and endpoints are known enter the active graph.
-- Host-specific graph scopes and unresolved historical endpoints remain fully inspectable.
DO $$
DECLARE r RECORD; from_ids UUID[]; to_ids UUID[];
BEGIN
    FOR r IN SELECT * FROM base_node_relation LOOP
        IF r.graph_id IS NOT NULL THEN
            INSERT INTO iot_relation_archive VALUES(r.id,to_jsonb(r),'Existing host-specific graph context retained without enabling namespace features');
            CONTINUE;
        END IF;
        IF r.relation='inclusion' THEN
            SELECT array_agg(id) INTO from_ids FROM iot_node WHERE source_type='iot_device' AND source_id=r.from_node_id;
            SELECT array_agg(id) INTO to_ids FROM iot_node WHERE source_type='iot_device' AND source_id=r.to_node_id;
        ELSIF r.relation='contains' THEN
            SELECT array_agg(id) INTO from_ids FROM iot_node WHERE kind IN ('GROUP','PROJECT') AND source_id=r.from_node_id;
            SELECT array_agg(id) INTO to_ids FROM iot_node WHERE kind IN ('GROUP','PROJECT') AND source_id=r.to_node_id;
        ELSE
            from_ids:=NULL; to_ids:=NULL;
        END IF;
        IF cardinality(from_ids)=1 AND cardinality(to_ids)=1 AND from_ids[1]<>to_ids[1] THEN
            INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
                VALUES(from_ids[1],to_ids[1],CASE WHEN r.relation='contains' THEN 'CONTAINS' ELSE 'DEVICE_CONTAINS' END)
                ON CONFLICT DO NOTHING;
        ELSE
            INSERT INTO iot_relation_archive VALUES(r.id,to_jsonb(r),'Missing or ambiguous original endpoint; no entity type was guessed');
        END IF;
    END LOOP;
END;
$$;

-- A shared registration trigger keeps new CRUD-created typed assets discoverable by the graph.
CREATE FUNCTION iot_register_asset_node() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO iot_node(kind,source_type,source_id,archived)
        VALUES(TG_ARGV[0],TG_TABLE_NAME,NEW.id,COALESCE((to_jsonb(NEW)->>'deleted')::integer,0)<>0)
        ON CONFLICT(source_type,source_id) DO UPDATE SET archived=EXCLUDED.archived;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_iot_device_node AFTER INSERT OR UPDATE ON iot_device
    FOR EACH ROW EXECUTE FUNCTION iot_register_asset_node('DEVICE');
CREATE TRIGGER trg_iot_product_node AFTER INSERT OR UPDATE ON iot_product
    FOR EACH ROW EXECUTE FUNCTION iot_register_asset_node('PRODUCT');

INSERT INTO iot_assembly_state(owner_id,revision,enabled)
    SELECT id,1,false FROM iot_node WHERE kind IN ('DEVICE','PRODUCT');

COMMENT ON TABLE iot_node IS 'Unified typed graph identity; source_type plus source_id preserves original asset IDs without collisions.';
COMMENT ON TABLE iot_relation_archive IS 'Original graph records that require host context or endpoint repair; never silently discarded.';

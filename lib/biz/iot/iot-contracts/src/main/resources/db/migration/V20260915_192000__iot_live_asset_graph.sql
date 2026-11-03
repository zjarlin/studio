-- Asset catalogs retain their typed payloads. The graph projects their current relations,
-- rather than maintaining a second editable copy of categories/projects/hierarchies.
ALTER TABLE iot_group RENAME TO iot_group_import;
CREATE VIEW iot_group AS
SELECT n.id,c.name,NULL::text AS description,0 AS sort FROM iot_node n
JOIN iot_device_category c ON n.source_type='iot_device_category' AND n.source_id=c.id
UNION ALL
SELECT n.id,c.name,NULL::text,COALESCE(c.sort,0) FROM iot_node n
JOIN iot_product_category c ON n.source_type='iot_product_category' AND n.source_id=c.id;

CREATE OR REPLACE FUNCTION iot_register_asset_node() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        UPDATE iot_node SET archived=true WHERE source_type=TG_TABLE_NAME AND source_id=OLD.id;
        RETURN OLD;
    END IF;
    INSERT INTO iot_node(kind,source_type,source_id,archived)
        VALUES(TG_ARGV[0],TG_TABLE_NAME,NEW.id,COALESCE((to_jsonb(NEW)->>'deleted')::integer,0)<>0)
        ON CONFLICT(source_type,source_id) DO UPDATE SET archived=EXCLUDED.archived;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_iot_device_category_node AFTER INSERT OR UPDATE OR DELETE ON iot_device_category
FOR EACH ROW EXECUTE FUNCTION iot_register_asset_node('GROUP');
CREATE TRIGGER trg_iot_product_category_node AFTER INSERT OR UPDATE OR DELETE ON iot_product_category
FOR EACH ROW EXECUTE FUNCTION iot_register_asset_node('GROUP');
CREATE TRIGGER trg_iot_project_node AFTER INSERT OR UPDATE OR DELETE ON iot_project
FOR EACH ROW EXECUTE FUNCTION iot_register_asset_node('PROJECT');

CREATE TABLE iot_asset_link_import AS SELECT * FROM iot_node_link
WHERE relation IN ('CLASSIFIES','PROJECT','CONTAINS','DEVICE_CONTAINS');
DELETE FROM iot_node_link WHERE relation IN ('CLASSIFIES','PROJECT','CONTAINS','DEVICE_CONTAINS');

CREATE VIEW iot_asset_relation AS
SELECT from_node_id,to_node_id,relation FROM iot_node_link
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
UNION
SELECT f.id,t.id,'DEVICE_CONTAINS' FROM base_node_relation r
JOIN iot_node f ON f.source_type='iot_device' AND f.source_id=r.from_node_id
JOIN iot_node t ON t.source_type='iot_device' AND t.source_id=r.to_node_id
WHERE r.relation='inclusion' AND r.graph_id IS NULL AND f.id<>t.id
UNION
SELECT f.id,t.id,'CONTAINS' FROM base_node_relation r
JOIN iot_node f ON f.kind IN ('GROUP','PROJECT') AND f.source_id=r.from_node_id
JOIN iot_node t ON t.kind IN ('GROUP','PROJECT') AND t.source_id=r.to_node_id
WHERE r.relation='contains' AND r.graph_id IS NULL AND f.id<>t.id
AND (SELECT count(*) FROM iot_node n WHERE n.kind IN ('GROUP','PROJECT') AND n.source_id=r.from_node_id)=1
AND (SELECT count(*) FROM iot_node n WHERE n.kind IN ('GROUP','PROJECT') AND n.source_id=r.to_node_id)=1;
COMMENT ON VIEW iot_asset_relation IS 'Live typed asset graph; assembly relations are stored once, catalog relations projected from their owners. Host graph scopes are excluded.';

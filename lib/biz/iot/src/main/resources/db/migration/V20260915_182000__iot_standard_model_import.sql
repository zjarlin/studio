-- Import helpers are removed at the end of this one-time migration.
CREATE FUNCTION iot_import_data_schema(definition JSONB) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE datatype TEXT := upper(COALESCE(definition->>'data_type',''));
BEGIN
    RETURN CASE datatype
        WHEN 'BOOL' THEN '{"type":"boolean"}'::jsonb
        WHEN 'BOOLEAN' THEN '{"type":"boolean"}'::jsonb
        WHEN 'INT' THEN '{"type":"integer"}'::jsonb
        WHEN 'LONG' THEN '{"type":"integer"}'::jsonb
        WHEN 'FLOAT' THEN '{"type":"number"}'::jsonb
        WHEN 'DOUBLE' THEN '{"type":"number"}'::jsonb
        WHEN 'STRING' THEN '{"type":"string"}'::jsonb
        WHEN 'TEXT' THEN '{"type":"string"}'::jsonb
        ELSE '{}'::jsonb END;
END;
$$;

CREATE FUNCTION iot_import_interaction(definition JSONB) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE result JSONB; schema JSONB:=iot_import_data_schema(definition);
BEGIN
    result:=jsonb_strip_nulls(jsonb_build_object(
        'title',COALESCE(NULLIF(definition->>'name',''),definition->>'identifier'),
        'description',definition->>'description',
        'legacy:definition',definition));
    IF definition->>'type'='1' THEN
        result:=result||schema||jsonb_strip_nulls(jsonb_build_object('unit',NULLIF(definition->>'unit',''),
            'readOnly',COALESCE(definition->>'access_mode','') NOT IN ('READ_WRITE','WRITE_ONLY'),
            'writeOnly',COALESCE(definition->>'access_mode','')='WRITE_ONLY'));
    ELSIF definition->>'type'='2' AND schema<>'{}'::jsonb THEN
        result:=result||jsonb_build_object('data',schema);
    ELSIF definition->>'type'='3' AND schema<>'{}'::jsonb THEN
        result:=result||jsonb_build_object('input',schema);
    END IF;
    RETURN result;
END;
$$;

CREATE FUNCTION iot_import_publish_model(owner UUID, model_key TEXT, title TEXT, body JSONB) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE model_id UUID:=gen_random_uuid(); document JSONB;
BEGIN
    document:=jsonb_build_object('@context',jsonb_build_array('https://www.w3.org/2022/wot/td/v1.1',jsonb_build_object('legacy','urn:iot:legacy:')),
        '@type','tm:ThingModel','id','urn:iot:model:'||model_id,'title',COALESCE(NULLIF(title,''),model_key))||body;
    INSERT INTO iot_node(id,kind) VALUES(model_id,'MODEL');
    INSERT INTO iot_model_document(id,model_key,version,title,document,digest)
        VALUES(model_id,model_key,1,document->>'title',document,encode(sha256(convert_to(document::text,'UTF8')),'hex'));
    INSERT INTO iot_node_link(from_node_id,to_node_id,relation) VALUES(owner,model_id,'MODEL');
    RETURN model_id;
END;
$$;

DO $$
DECLARE owner RECORD; point RECORD; document JSONB; section TEXT; identifier TEXT; seen JSONB; model_id UUID;
BEGIN
    FOR owner IN SELECT p.id,p.name,n.id AS node_id FROM iot_product p JOIN iot_node n ON n.source_type='iot_product' AND n.source_id=p.id LOOP
        document:='{"properties":{},"actions":{},"events":{}}'::jsonb;
        seen:='{}'::jsonb;
        FOR point IN SELECT m.* FROM iot_product_thing_model l JOIN iot_thing_model m ON m.id=l.thing_model_id
                     WHERE l.product_id=owner.id AND m.deleted=0 ORDER BY m.id LOOP
            section:=CASE point.type WHEN '1' THEN 'properties' WHEN '2' THEN 'events' WHEN '3' THEN 'actions' ELSE NULL END;
            IF section IS NULL THEN
                INSERT INTO iot_import_note(source_type,source_id,reason,document) VALUES('iot_thing_model',point.id,'Unknown interaction kind retained',to_jsonb(point));
                CONTINUE;
            END IF;
            identifier:=point.identifier;
            IF seen ? (section||':'||identifier) THEN
                INSERT INTO iot_import_note(source_type,source_id,reason,document)
                    VALUES('iot_thing_model',point.id,'Duplicate identifier retained with source ID suffix',to_jsonb(point));
                identifier:=identifier||'__'||point.id;
            END IF;
            seen:=seen||jsonb_build_object(section||':'||identifier,true);
            document:=jsonb_set(document,ARRAY[section,identifier],iot_import_interaction(to_jsonb(point)),true);
        END LOOP;
        PERFORM iot_import_publish_model(owner.node_id,'import.product.'||owner.id,owner.name,document);
    END LOOP;

    -- Devices pin the product model present at migration. Later product edits do not change it.
    INSERT INTO iot_node_link(from_node_id,to_node_id,relation)
        SELECT d.id,m.to_node_id,'MODEL' FROM iot_node d JOIN iot_node_link p ON p.from_node_id=d.id AND p.relation='PRODUCT'
        JOIN iot_node_link m ON m.from_node_id=p.to_node_id AND m.relation='MODEL' WHERE d.kind='DEVICE';

    FOR owner IN SELECT DISTINCT d.id,d.name,n.id AS node_id FROM iot_device d
        JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id
        JOIN iot_device_thing_model own ON own.device_id=d.id LOOP
        SELECT m.document-'id'-'title'-'@context'-'@type' INTO document FROM iot_node_link l
            JOIN iot_model_document m ON m.id=l.to_node_id WHERE l.from_node_id=owner.node_id AND l.relation='MODEL';
        document:=COALESCE(document,'{"properties":{},"actions":{},"events":{}}'::jsonb);
        seen:='{}'::jsonb;
        FOR point IN SELECT m.* FROM iot_device_thing_model l JOIN iot_thing_model m ON m.id=l.thing_model_id
                     WHERE l.device_id=owner.id AND m.deleted=0 ORDER BY m.id LOOP
            section:=CASE point.type WHEN '1' THEN 'properties' WHEN '2' THEN 'events' WHEN '3' THEN 'actions' ELSE NULL END;
            IF section IS NULL THEN CONTINUE; END IF;
            identifier:=point.identifier;
            IF seen ? (section||':'||identifier) THEN
                INSERT INTO iot_import_note(source_type,source_id,reason,document)
                    VALUES('iot_thing_model',point.id,'Duplicate device identifier retained with source ID suffix',to_jsonb(point));
                identifier:=identifier||'__'||point.id;
            END IF;
            seen:=seen||jsonb_build_object(section||':'||identifier,true);
            document:=jsonb_set(document,ARRAY[section,identifier],iot_import_interaction(to_jsonb(point)),true);
        END LOOP;
        DELETE FROM iot_node_link WHERE from_node_id=owner.node_id AND relation='MODEL';
        PERFORM iot_import_publish_model(owner.node_id,'import.device.'||owner.id,owner.name,document);
    END LOOP;

    FOR owner IN SELECT l.from_node_id AS node_id,m.document FROM iot_node_link l
        JOIN iot_model_document m ON m.id=l.to_node_id WHERE l.relation='MODEL' LOOP
        FOREACH section IN ARRAY ARRAY['properties','actions','events'] LOOP
            FOR identifier IN SELECT jsonb_object_keys(COALESCE(owner.document->section,'{}'::jsonb)) LOOP
                model_id:=gen_random_uuid();
                INSERT INTO iot_node(id,kind) VALUES(model_id,CASE section WHEN 'properties' THEN 'PROPERTY' WHEN 'actions' THEN 'ACTION' ELSE 'EVENT' END);
                INSERT INTO iot_interaction_instance(id,identifier,kind)
                    SELECT model_id,identifier,kind FROM iot_node WHERE id=model_id;
                INSERT INTO iot_node_link(from_node_id,to_node_id,relation,slot)
                    SELECT owner.node_id,model_id,kind,identifier FROM iot_node WHERE id=model_id;
            END LOOP;
        END LOOP;
    END LOOP;
END;
$$;

DROP FUNCTION iot_import_publish_model(UUID,TEXT,TEXT,JSONB);
DROP FUNCTION iot_import_interaction(JSONB);
DROP FUNCTION iot_import_data_schema(JSONB);

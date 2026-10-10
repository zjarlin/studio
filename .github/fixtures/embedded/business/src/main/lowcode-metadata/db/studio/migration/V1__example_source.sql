-- 验证业务归属与源码归属分离，编译时通过 JDBC 读取。
INSERT INTO ${studioSchema}.lowcode_definition (id, code, display_name)
VALUES (1, '${contributorId}', 'Example business');

INSERT INTO ${studioSchema}.library_definition (id, spec)
VALUES (1, '{"packagePrefix":"example"}');

INSERT INTO ${studioSchema}.library_feature (id, library_id, feature_code, name)
VALUES (1, 1, 'catalog', 'Catalog');

INSERT INTO ${studioSchema}.lowcode_model
    (id, feature_id, model_code, name, class_name, table_name, model_type, entity_config)
VALUES (1, 1, 'exampleSource', 'Example source', 'ExampleSource', 'example_source', 'MAPPED_SUPERCLASS',
    '{"sourceMode":"GENERATED","sourceContributorId":"example.library","baseMode":"INHERITED"}');

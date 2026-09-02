ALTER TABLE ${studioSchema}.lowcode_model
    DROP CONSTRAINT lowcode_model_feature_id_fkey,
    ADD CONSTRAINT lowcode_model_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

ALTER TABLE ${studioSchema}.lowcode_dto
    DROP CONSTRAINT lowcode_dto_feature_id_fkey,
    ADD CONSTRAINT lowcode_dto_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

ALTER TABLE ${studioSchema}.lowcode_api_contract
    DROP CONSTRAINT lowcode_api_contract_feature_id_fkey,
    ADD CONSTRAINT lowcode_api_contract_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

ALTER TABLE ${studioSchema}.convention_file
    DROP CONSTRAINT convention_file_feature_id_fkey,
    ADD CONSTRAINT convention_file_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

ALTER TABLE ${studioSchema}.lowcode_constant_group
    DROP CONSTRAINT lowcode_constant_group_feature_id_fkey,
    ADD CONSTRAINT lowcode_constant_group_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

ALTER TABLE ${studioSchema}.lowcode_function
    DROP CONSTRAINT lowcode_function_feature_id_fkey,
    ADD CONSTRAINT lowcode_function_feature_id_fkey
        FOREIGN KEY (feature_id) REFERENCES ${studioSchema}.library_feature (id) ON DELETE CASCADE;

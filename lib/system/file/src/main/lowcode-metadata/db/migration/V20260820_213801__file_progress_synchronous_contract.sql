UPDATE lowcode_api_contract
SET operations = (
        SELECT jsonb_agg(
            operation.value || jsonb_build_object('suspending', false)
            ORDER BY operation.ordinality
        )
        FROM jsonb_array_elements(operations) WITH ORDINALITY AS operation(value, ordinality)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-20 21:38:01'
WHERE contract_code = 'fileUploadProgress';

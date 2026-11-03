ALTER TABLE "iot_product_category"
    DROP COLUMN IF EXISTS "breadcrumb_ids",
    DROP COLUMN IF EXISTS "breadcrumbs",
    DROP COLUMN IF EXISTS "leaf_flag";

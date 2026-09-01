ALTER TABLE "infra_api_error_log"
    ALTER COLUMN "request_params" TYPE TEXT,
    ALTER COLUMN "user_agent" TYPE TEXT,
    ALTER COLUMN "exception_message" TYPE TEXT,
    ALTER COLUMN "exception_root_cause_message" TYPE TEXT,
    ALTER COLUMN "exception_stack_trace" TYPE TEXT;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PplStatus" AS ENUM ('DRAFT', 'IN_APPROVAL', 'REVISION_REQUIRED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "FieldSection" AS ENUM ('HEADER', 'DETAIL', 'SCHEDULE');

-- CreateEnum
CREATE TYPE "FieldType" AS ENUM ('TEXT', 'TEXTAREA', 'NUMBER', 'CURRENCY', 'PERCENT', 'DATE', 'MONTH', 'SELECT', 'BOOLEAN', 'URL', 'FORMULA');

-- CreateEnum
CREATE TYPE "FieldSemantic" AS ENUM ('NONE', 'AMOUNT', 'MONTHLY_COST', 'TARGET_SALES', 'AVG_SALES');

-- CreateEnum
CREATE TYPE "ApproverSource" AS ENUM ('PIC_MANAGER', 'MAPPING', 'USER');

-- CreateEnum
CREATE TYPE "VacantPolicy" AS ENUM ('SKIP', 'BLOCK');

-- CreateEnum
CREATE TYPE "InstanceStatus" AS ENUM ('RUNNING', 'APPROVED', 'REJECTED', 'REVISION', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StepStatus" AS ENUM ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'REVISION', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Decision" AS ENUM ('APPROVED', 'REJECTED', 'REVISION');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('MT', 'GT');

-- CreateEnum
CREATE TYPE "TaxEntity" AS ENUM ('BADAN', 'ORANG_PRIBADI');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('NONE', 'PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" VARCHAR(60) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254),
    "password_hash" VARCHAR(100),
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_logins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(80) NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zones" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(50) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "zone_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "region_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "cities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pic_areas" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "city_id" UUID NOT NULL,
    "manager_id" UUID,
    "supervisor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pic_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outlets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "city_id" UUID NOT NULL,
    "channel" "Channel",
    "address" TEXT,
    "pic_name" VARCHAR(150),
    "pic_phone" VARCHAR(50),
    "tax_entity" "TaxEntity",
    "is_pkp" BOOLEAN,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "outlets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brands" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_objects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category" VARCHAR(100) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "ppn" DECIMAL(7,4),
    "badan_pph23" DECIMAL(7,4),
    "badan_pph4_2" DECIMAL(7,4),
    "op_pph17" VARCHAR(50),
    "op_pph4_2" DECIMAL(7,4),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "tax_objects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ppl_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "number_code" VARCHAR(12) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "vat_applicable" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ppl_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_type_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
    "sections" JSONB NOT NULL DEFAULT '{}',
    "required_attachments" JSONB NOT NULL DEFAULT '[]',
    "claim_terms" JSONB NOT NULL DEFAULT '[]',
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_template_fields" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "template_id" UUID NOT NULL,
    "section" "FieldSection" NOT NULL,
    "key" VARCHAR(41) NOT NULL,
    "label" VARCHAR(150) NOT NULL,
    "type" "FieldType" NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB,
    "formula" VARCHAR(500),
    "format" VARCHAR(20),
    "semantic" "FieldSemantic" NOT NULL DEFAULT 'NONE',
    "help_text" VARCHAR(500),
    "min" DECIMAL(20,4),
    "max" DECIMAL(20,4),
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_template_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_workflows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_type_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_workflow_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workflow_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_workflow_steps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "version_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "role_id" UUID NOT NULL,
    "approver_source" "ApproverSource" NOT NULL,
    "user_id" UUID,
    "vacant_policy" "VacantPolicy" NOT NULL DEFAULT 'BLOCK',
    "min_amount" DECIMAL(18,2),
    "sla_hours" INTEGER NOT NULL DEFAULT 48,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_approver_mappings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "role_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "zone_id" UUID,
    "region_id" UUID,
    "city_id" UUID,
    "ppl_type_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_approver_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_number_sequences" (
    "ppl_type_id" UUID NOT NULL,
    "prefix" VARCHAR(20) NOT NULL DEFAULT 'ORE',
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ppl_number_sequences_pkey" PRIMARY KEY ("ppl_type_id")
);

-- CreateTable
CREATE TABLE "ppl_headers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_number" VARCHAR(50) NOT NULL,
    "ppl_type_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "status" "PplStatus" NOT NULL DEFAULT 'DRAFT',
    "revision_no" INTEGER NOT NULL DEFAULT 0,
    "title" VARCHAR(200) NOT NULL,
    "city_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "background" TEXT,
    "purpose" TEXT,
    "notes" TEXT,
    "period_start" DATE,
    "period_end" DATE,
    "tax_object_id" UUID,
    "previous_ppl_id" UUID,
    "header_data" JSONB NOT NULL DEFAULT '{}',
    "vat_rate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "target_sales" DECIMAL(18,2),
    "avg_sales" DECIMAL(18,2),
    "cost_ratio" DECIMAL(18,6),
    "ho_remarks" TEXT,
    "cancel_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "lock_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ppl_headers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_details" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "section" "FieldSection" NOT NULL DEFAULT 'DETAIL',
    "line_no" INTEGER NOT NULL,
    "city_id" UUID,
    "outlet_id" UUID,
    "outlet_name" VARCHAR(200),
    "brand_id" UUID,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_budgets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "brand_id" UUID,
    "planned_amount" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "target_sales" DECIMAL(18,2),
    "approved_amount" DECIMAL(18,2),
    "actual_amount" DECIMAL(18,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "ppl_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_revisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "submitted_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ppl_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_workflow_instances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "status" "InstanceStatus" NOT NULL DEFAULT 'RUNNING',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "created_by" UUID,

    CONSTRAINT "ppl_workflow_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_workflow_instance_steps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "instance_id" UUID NOT NULL,
    "step_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "role_id" UUID NOT NULL,
    "approver_id" UUID,
    "status" "StepStatus" NOT NULL DEFAULT 'WAITING',
    "skip_reason" VARCHAR(200),
    "sla_hours" INTEGER NOT NULL,
    "activated_at" TIMESTAMPTZ(3),
    "due_at" TIMESTAMPTZ(3),
    "acted_at" TIMESTAMPTZ(3),
    "last_reminder_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ppl_workflow_instance_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_approvals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "instance_step_id" UUID NOT NULL,
    "approver_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "decision" "Decision" NOT NULL,
    "comment" TEXT,
    "ip" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ppl_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "file_objects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "bucket" VARCHAR(63) NOT NULL,
    "object_key" VARCHAR(1024) NOT NULL,
    "s3_version_id" VARCHAR(1024),
    "original_filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(150) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "FileStatus" NOT NULL DEFAULT 'PENDING',
    "scan_status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "scan_detail" VARCHAR(300),
    "scanned_at" TIMESTAMPTZ(3),
    "upload_id" VARCHAR(1024),
    "category" VARCHAR(50) NOT NULL,
    "replaces_attachment_id" UUID,
    "uploaded_by" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "file_objects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_attachments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ppl_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "category" VARCHAR(50) NOT NULL,
    "group_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "locked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ppl_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppl_notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "ppl_id" UUID,
    "type" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "email_status" "EmailStatus" NOT NULL DEFAULT 'NONE',
    "email_attempts" INTEGER NOT NULL DEFAULT 0,
    "email_error" VARCHAR(500),
    "email_sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ppl_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "action" VARCHAR(60) NOT NULL,
    "entity" VARCHAR(50) NOT NULL,
    "entity_id" VARCHAR(50),
    "detail" JSONB,
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_full_name_idx" ON "users"("full_name");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "zones_name_key" ON "zones"("name");

-- CreateIndex
CREATE UNIQUE INDEX "regions_name_key" ON "regions"("name");

-- CreateIndex
CREATE INDEX "regions_zone_id_idx" ON "regions"("zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "cities_name_key" ON "cities"("name");

-- CreateIndex
CREATE INDEX "cities_region_id_idx" ON "cities"("region_id");

-- CreateIndex
CREATE UNIQUE INDEX "pic_areas_city_id_key" ON "pic_areas"("city_id");

-- CreateIndex
CREATE INDEX "pic_areas_manager_id_idx" ON "pic_areas"("manager_id");

-- CreateIndex
CREATE INDEX "pic_areas_supervisor_id_idx" ON "pic_areas"("supervisor_id");

-- CreateIndex
CREATE UNIQUE INDEX "outlets_code_key" ON "outlets"("code");

-- CreateIndex
CREATE INDEX "outlets_city_id_idx" ON "outlets"("city_id");

-- CreateIndex
CREATE INDEX "outlets_name_idx" ON "outlets"("name");

-- CreateIndex
CREATE UNIQUE INDEX "brands_code_key" ON "brands"("code");

-- CreateIndex
CREATE UNIQUE INDEX "tax_objects_category_name_key" ON "tax_objects"("category", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_types_code_key" ON "ppl_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_types_number_code_key" ON "ppl_types"("number_code");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_templates_ppl_type_id_version_key" ON "ppl_templates"("ppl_type_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_template_fields_template_id_section_key_key" ON "ppl_template_fields"("template_id", "section", "key");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_workflows_ppl_type_id_key" ON "ppl_workflows"("ppl_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_workflow_versions_workflow_id_version_key" ON "ppl_workflow_versions"("workflow_id", "version");

-- CreateIndex
CREATE INDEX "ppl_workflow_steps_role_id_idx" ON "ppl_workflow_steps"("role_id");

-- CreateIndex
CREATE INDEX "ppl_workflow_steps_user_id_idx" ON "ppl_workflow_steps"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_workflow_steps_version_id_sequence_key" ON "ppl_workflow_steps"("version_id", "sequence");

-- CreateIndex
CREATE INDEX "ppl_approver_mappings_role_id_idx" ON "ppl_approver_mappings"("role_id");

-- CreateIndex
CREATE INDEX "ppl_approver_mappings_user_id_idx" ON "ppl_approver_mappings"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_headers_ppl_number_key" ON "ppl_headers"("ppl_number");

-- CreateIndex
CREATE INDEX "ppl_headers_status_created_at_idx" ON "ppl_headers"("status", "created_at");

-- CreateIndex
CREATE INDEX "ppl_headers_requester_id_idx" ON "ppl_headers"("requester_id");

-- CreateIndex
CREATE INDEX "ppl_headers_city_id_idx" ON "ppl_headers"("city_id");

-- CreateIndex
CREATE INDEX "ppl_headers_ppl_type_id_idx" ON "ppl_headers"("ppl_type_id");

-- CreateIndex
CREATE INDEX "ppl_headers_created_at_idx" ON "ppl_headers"("created_at");

-- CreateIndex
CREATE INDEX "ppl_headers_previous_ppl_id_idx" ON "ppl_headers"("previous_ppl_id");

-- CreateIndex
CREATE INDEX "ppl_headers_template_id_idx" ON "ppl_headers"("template_id");

-- CreateIndex
CREATE INDEX "ppl_details_outlet_id_idx" ON "ppl_details"("outlet_id");

-- CreateIndex
CREATE INDEX "ppl_details_brand_id_idx" ON "ppl_details"("brand_id");

-- CreateIndex
CREATE INDEX "ppl_details_city_id_idx" ON "ppl_details"("city_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_details_ppl_id_section_line_no_key" ON "ppl_details"("ppl_id", "section", "line_no");

-- CreateIndex
CREATE INDEX "ppl_budgets_ppl_id_idx" ON "ppl_budgets"("ppl_id");

-- CreateIndex
CREATE INDEX "ppl_budgets_brand_id_idx" ON "ppl_budgets"("brand_id");

-- CreateIndex
CREATE INDEX "ppl_revisions_submitted_by_idx" ON "ppl_revisions"("submitted_by");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_revisions_ppl_id_revision_no_key" ON "ppl_revisions"("ppl_id", "revision_no");

-- CreateIndex
CREATE INDEX "ppl_workflow_instances_version_id_idx" ON "ppl_workflow_instances"("version_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_workflow_instances_ppl_id_revision_no_key" ON "ppl_workflow_instances"("ppl_id", "revision_no");

-- CreateIndex
CREATE INDEX "ppl_workflow_instance_steps_approver_id_status_idx" ON "ppl_workflow_instance_steps"("approver_id", "status");

-- CreateIndex
CREATE INDEX "ppl_workflow_instance_steps_status_due_at_idx" ON "ppl_workflow_instance_steps"("status", "due_at");

-- CreateIndex
CREATE INDEX "ppl_workflow_instance_steps_step_id_idx" ON "ppl_workflow_instance_steps"("step_id");

-- CreateIndex
CREATE INDEX "ppl_workflow_instance_steps_role_id_idx" ON "ppl_workflow_instance_steps"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_workflow_instance_steps_instance_id_sequence_key" ON "ppl_workflow_instance_steps"("instance_id", "sequence");

-- CreateIndex
CREATE INDEX "ppl_approvals_ppl_id_idx" ON "ppl_approvals"("ppl_id");

-- CreateIndex
CREATE INDEX "ppl_approvals_approver_id_idx" ON "ppl_approvals"("approver_id");

-- CreateIndex
CREATE INDEX "ppl_approvals_instance_step_id_idx" ON "ppl_approvals"("instance_step_id");

-- CreateIndex
CREATE UNIQUE INDEX "file_objects_object_key_key" ON "file_objects"("object_key");

-- CreateIndex
CREATE INDEX "file_objects_status_expires_at_idx" ON "file_objects"("status", "expires_at");

-- CreateIndex
CREATE INDEX "file_objects_scan_status_idx" ON "file_objects"("scan_status");

-- CreateIndex
CREATE INDEX "file_objects_ppl_id_idx" ON "file_objects"("ppl_id");

-- CreateIndex
CREATE INDEX "file_objects_uploaded_by_idx" ON "file_objects"("uploaded_by");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_attachments_file_id_key" ON "ppl_attachments"("file_id");

-- CreateIndex
CREATE INDEX "ppl_attachments_ppl_id_is_current_idx" ON "ppl_attachments"("ppl_id", "is_current");

-- CreateIndex
CREATE UNIQUE INDEX "ppl_attachments_group_id_version_key" ON "ppl_attachments"("group_id", "version");

-- CreateIndex
CREATE INDEX "ppl_notifications_user_id_read_at_created_at_idx" ON "ppl_notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "ppl_notifications_email_status_created_at_idx" ON "ppl_notifications"("email_status", "created_at");

-- CreateIndex
CREATE INDEX "ppl_notifications_ppl_id_idx" ON "ppl_notifications"("ppl_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regions" ADD CONSTRAINT "regions_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cities" ADD CONSTRAINT "cities_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pic_areas" ADD CONSTRAINT "pic_areas_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pic_areas" ADD CONSTRAINT "pic_areas_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pic_areas" ADD CONSTRAINT "pic_areas_supervisor_id_fkey" FOREIGN KEY ("supervisor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outlets" ADD CONSTRAINT "outlets_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_templates" ADD CONSTRAINT "ppl_templates_ppl_type_id_fkey" FOREIGN KEY ("ppl_type_id") REFERENCES "ppl_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_template_fields" ADD CONSTRAINT "ppl_template_fields_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "ppl_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflows" ADD CONSTRAINT "ppl_workflows_ppl_type_id_fkey" FOREIGN KEY ("ppl_type_id") REFERENCES "ppl_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_versions" ADD CONSTRAINT "ppl_workflow_versions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "ppl_workflows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_steps" ADD CONSTRAINT "ppl_workflow_steps_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "ppl_workflow_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_steps" ADD CONSTRAINT "ppl_workflow_steps_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_steps" ADD CONSTRAINT "ppl_workflow_steps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "regions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approver_mappings" ADD CONSTRAINT "ppl_approver_mappings_ppl_type_id_fkey" FOREIGN KEY ("ppl_type_id") REFERENCES "ppl_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_number_sequences" ADD CONSTRAINT "ppl_number_sequences_ppl_type_id_fkey" FOREIGN KEY ("ppl_type_id") REFERENCES "ppl_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_ppl_type_id_fkey" FOREIGN KEY ("ppl_type_id") REFERENCES "ppl_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "ppl_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_tax_object_id_fkey" FOREIGN KEY ("tax_object_id") REFERENCES "tax_objects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_headers" ADD CONSTRAINT "ppl_headers_previous_ppl_id_fkey" FOREIGN KEY ("previous_ppl_id") REFERENCES "ppl_headers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_details" ADD CONSTRAINT "ppl_details_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_details" ADD CONSTRAINT "ppl_details_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_details" ADD CONSTRAINT "ppl_details_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_details" ADD CONSTRAINT "ppl_details_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_budgets" ADD CONSTRAINT "ppl_budgets_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_budgets" ADD CONSTRAINT "ppl_budgets_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_revisions" ADD CONSTRAINT "ppl_revisions_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_revisions" ADD CONSTRAINT "ppl_revisions_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instances" ADD CONSTRAINT "ppl_workflow_instances_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instances" ADD CONSTRAINT "ppl_workflow_instances_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "ppl_workflow_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instance_steps" ADD CONSTRAINT "ppl_workflow_instance_steps_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "ppl_workflow_instances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instance_steps" ADD CONSTRAINT "ppl_workflow_instance_steps_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "ppl_workflow_steps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instance_steps" ADD CONSTRAINT "ppl_workflow_instance_steps_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_workflow_instance_steps" ADD CONSTRAINT "ppl_workflow_instance_steps_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approvals" ADD CONSTRAINT "ppl_approvals_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approvals" ADD CONSTRAINT "ppl_approvals_instance_step_id_fkey" FOREIGN KEY ("instance_step_id") REFERENCES "ppl_workflow_instance_steps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_approvals" ADD CONSTRAINT "ppl_approvals_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_objects" ADD CONSTRAINT "file_objects_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_objects" ADD CONSTRAINT "file_objects_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_attachments" ADD CONSTRAINT "ppl_attachments_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_attachments" ADD CONSTRAINT "ppl_attachments_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "file_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_notifications" ADD CONSTRAINT "ppl_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppl_notifications" ADD CONSTRAINT "ppl_notifications_ppl_id_fkey" FOREIGN KEY ("ppl_id") REFERENCES "ppl_headers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


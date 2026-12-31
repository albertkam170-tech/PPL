# Entity relationship diagram

Generated from `apps/api/prisma/schema.prisma` by `npm run docs:erd`. Primary keys are UUIDs, times are TIMESTAMPTZ and money is NUMERIC. The columns created_at, updated_at, created_by and updated_by are left out here.

## Users and access

```mermaid
erDiagram
  users {
    String id PK
    String username UK
    String full_name
    String email UK
    String password_hash
    Boolean must_change_password
    Boolean is_active
    Int failed_logins
    DateTime locked_until
    DateTime last_login_at
    DateTime deleted_at
  }
  roles {
    String id PK
    String code UK
    String name
    String description
  }
  permissions {
    String id PK
    String code UK
    String description
  }
  role_permissions {
    String role_id FK
    String permission_id FK
  }
  roles ||--o{ role_permissions : role
  permissions ||--o{ role_permissions : permission
  user_roles {
    String user_id FK
    String role_id FK
  }
  users ||--o{ user_roles : user
  roles ||--o{ user_roles : role
  refresh_tokens {
    String id PK
    String user_id FK
    String family_id
    String token_hash UK
    DateTime expires_at
    DateTime used_at
    DateTime revoked_at
    String ip
    String user_agent
  }
  users ||--o{ refresh_tokens : user
```

## Areas and master data

```mermaid
erDiagram
  zones {
    String id PK
    String name UK
  }
  regions {
    String id PK
    String name UK
    String zone_id FK
  }
  zones ||--o{ regions : zone
  cities {
    String id PK
    String name UK
    String region_id FK
  }
  regions ||--o{ cities : region
  pic_areas {
    String id PK
    String city_id FK
    String manager_id FK
    String supervisor_id FK
  }
  cities ||--o| pic_areas : city
  users |o--o{ pic_areas : manager
  users |o--o{ pic_areas : supervisor
  outlets {
    String id PK
    String code UK
    String name
    String city_id FK
    Channel channel
    String address
    String pic_name
    String pic_phone
    TaxEntity tax_entity
    Boolean is_pkp
    Boolean is_active
    DateTime deleted_at
  }
  cities ||--o{ outlets : city
  brands {
    String id PK
    String code UK
    String name
    Boolean is_active
    DateTime deleted_at
  }
  tax_objects {
    String id PK
    String category
    String name
    Decimal ppn
    Decimal badan_pph23
    Decimal badan_pph4_2
    String op_pph17
    Decimal op_pph4_2
    Int sort_order
  }
  system_settings {
    String key PK
    Json value
  }
```

## Form and workflow definitions

```mermaid
erDiagram
  ppl_types {
    String id PK
    String code UK
    String number_code UK
    String name
    String description
    Boolean vat_applicable
    Boolean is_active
    Int sort_order
    DateTime deleted_at
  }
  ppl_templates {
    String id PK
    String ppl_type_id FK
    Int version
    String name
    VersionStatus status
    Json sections
    Json required_attachments
    Json claim_terms
    DateTime published_at
  }
  ppl_types ||--o{ ppl_templates : pplType
  ppl_template_fields {
    String id PK
    String template_id FK
    FieldSection section
    String key
    String label
    FieldType type
    Boolean required
    Json options
    String formula
    String format
    FieldSemantic semantic
    String help_text
    Decimal min
    Decimal max
    Int sort_order
  }
  ppl_templates ||--o{ ppl_template_fields : template
  ppl_workflows {
    String id PK
    String ppl_type_id FK
    String name
  }
  ppl_types ||--o| ppl_workflows : pplType
  ppl_workflow_versions {
    String id PK
    String workflow_id FK
    Int version
    VersionStatus status
    DateTime published_at
  }
  ppl_workflows ||--o{ ppl_workflow_versions : workflow
  ppl_workflow_steps {
    String id PK
    String version_id FK
    Int sequence
    String name
    String role_id FK
    ApproverSource approver_source
    String user_id FK
    VacantPolicy vacant_policy
    Decimal min_amount
    Int sla_hours
  }
  ppl_workflow_versions ||--o{ ppl_workflow_steps : version
  roles ||--o{ ppl_workflow_steps : role
  users |o--o{ ppl_workflow_steps : user
  ppl_approver_mappings {
    String id PK
    String role_id FK
    String user_id FK
    String zone_id FK
    String region_id FK
    String city_id FK
    String ppl_type_id FK
  }
  roles ||--o{ ppl_approver_mappings : role
  users ||--o{ ppl_approver_mappings : user
  zones |o--o{ ppl_approver_mappings : zone
  regions |o--o{ ppl_approver_mappings : region
  cities |o--o{ ppl_approver_mappings : city
  ppl_types |o--o{ ppl_approver_mappings : pplType
  ppl_number_sequences {
    String ppl_type_id PK
    String prefix
    Int last_value
  }
  ppl_types ||--o| ppl_number_sequences : pplType
```

## Requests and approvals

```mermaid
erDiagram
  ppl_headers {
    String id PK
    String ppl_number UK
    String ppl_type_id FK
    String template_id FK
    PplStatus status
    Int revision_no
    String title
    String city_id FK
    String requester_id FK
    String background
    String purpose
    String notes
    DateTime period_start
    DateTime period_end
    String tax_object_id FK
    String previous_ppl_id FK
    Json header_data
    Decimal vat_rate
    Decimal amount
    Decimal vat_amount
    Decimal total_amount
    Decimal target_sales
    Decimal avg_sales
    Decimal cost_ratio
    String ho_remarks
    String cancel_reason
    DateTime submitted_at
    DateTime completed_at
    Int lock_version
    DateTime deleted_at
  }
  ppl_types ||--o{ ppl_headers : pplType
  ppl_templates ||--o{ ppl_headers : template
  cities ||--o{ ppl_headers : city
  users ||--o{ ppl_headers : requester
  tax_objects |o--o{ ppl_headers : taxObject
  ppl_headers |o--o{ ppl_headers : previousPpl
  ppl_details {
    String id PK
    String ppl_id FK
    FieldSection section
    Int line_no
    String city_id FK
    String outlet_id FK
    String outlet_name
    String brand_id FK
    Decimal amount
    Json data
  }
  ppl_headers ||--o{ ppl_details : ppl
  cities |o--o{ ppl_details : city
  outlets |o--o{ ppl_details : outlet
  brands |o--o{ ppl_details : brand
  ppl_budgets {
    String id PK
    String ppl_id FK
    String brand_id FK
    Decimal planned_amount
    Decimal vat_amount
    Decimal total_amount
    Decimal target_sales
    Decimal approved_amount
    Decimal actual_amount
  }
  ppl_headers ||--o{ ppl_budgets : ppl
  brands |o--o{ ppl_budgets : brand
  ppl_revisions {
    String id PK
    String ppl_id FK
    Int revision_no
    Json snapshot
    String submitted_by FK
    DateTime submitted_at
  }
  ppl_headers ||--o{ ppl_revisions : ppl
  users ||--o{ ppl_revisions : user
  ppl_workflow_instances {
    String id PK
    String ppl_id FK
    String version_id FK
    Int revision_no
    InstanceStatus status
    DateTime started_at
    DateTime completed_at
  }
  ppl_headers ||--o{ ppl_workflow_instances : ppl
  ppl_workflow_versions ||--o{ ppl_workflow_instances : version
  ppl_workflow_instance_steps {
    String id PK
    String instance_id FK
    String step_id FK
    Int sequence
    String name
    String role_id FK
    String approver_id FK
    StepStatus status
    String skip_reason
    Int sla_hours
    DateTime activated_at
    DateTime due_at
    DateTime acted_at
    DateTime last_reminder_at
  }
  ppl_workflow_instances ||--o{ ppl_workflow_instance_steps : instance
  ppl_workflow_steps ||--o{ ppl_workflow_instance_steps : step
  roles ||--o{ ppl_workflow_instance_steps : role
  users |o--o{ ppl_workflow_instance_steps : approver
  ppl_approvals {
    String id PK
    String ppl_id FK
    String instance_step_id FK
    String approver_id FK
    Int revision_no
    Decision decision
    String comment
    String ip
  }
  ppl_headers ||--o{ ppl_approvals : ppl
  ppl_workflow_instance_steps ||--o{ ppl_approvals : instanceStep
  users ||--o{ ppl_approvals : approver
```

## Documents, notifications, audit

```mermaid
erDiagram
  file_objects {
    String id PK
    String ppl_id FK
    String bucket
    String object_key UK
    String s3_version_id
    String original_filename
    String mime_type
    BigInt size_bytes
    String sha256
    FileStatus status
    ScanStatus scan_status
    String scan_detail
    DateTime scanned_at
    String upload_id
    String category
    String replaces_attachment_id
    String uploaded_by FK
    DateTime expires_at
    DateTime uploaded_at
    DateTime deleted_at
  }
  ppl_headers ||--o{ file_objects : ppl
  users ||--o{ file_objects : uploader
  ppl_attachments {
    String id PK
    String ppl_id FK
    String file_id FK
    String category
    String group_id
    Int version
    Boolean is_current
    DateTime locked_at
    DateTime deleted_at
  }
  ppl_headers ||--o{ ppl_attachments : ppl
  file_objects ||--o| ppl_attachments : file
  ppl_notifications {
    String id PK
    String user_id FK
    String ppl_id FK
    String type
    String title
    String body
    DateTime read_at
    EmailStatus email_status
    Int email_attempts
    String email_error
    DateTime email_sent_at
  }
  users ||--o{ ppl_notifications : user
  ppl_headers |o--o{ ppl_notifications : ppl
  audit_logs {
    String id PK
    String user_id FK
    String action
    String entity
    String entity_id
    Json detail
    String ip
    String user_agent
  }
  users |o--o{ audit_logs : user
```

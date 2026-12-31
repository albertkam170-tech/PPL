resource "aws_kms_key" "main" {
  description         = "${local.name}: database, documents and secrets"
  enable_key_rotation = true
}
resource "aws_kms_alias" "main" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.main.key_id
}

# --- Secrets. Values are write-only: they are not in the Terraform state.
# To replace one, raise its *_wo_version (for the password: both here and in the database).
ephemeral "random_password" "db" {
  length  = 40
  special = false
}
ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}
ephemeral "random_password" "admin" {
  length      = 20
  special     = false
  min_lower   = 1
  min_upper   = 1
  min_numeric = 1
}
resource "aws_secretsmanager_secret" "s" {
  for_each   = toset(["db-password", "database-url", "jwt-secret", "smtp-password", "first-admin-password"])
  name       = "${local.name}/${each.value}"
  kms_key_id = aws_kms_key.main.arn
}
resource "aws_secretsmanager_secret_version" "db_password" {
  secret_id                = aws_secretsmanager_secret.s["db-password"].id
  secret_string_wo         = ephemeral.random_password.db.result
  secret_string_wo_version = 1
}
resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id                = aws_secretsmanager_secret.s["jwt-secret"].id
  secret_string_wo         = ephemeral.random_password.jwt.result
  secret_string_wo_version = 1
}
resource "aws_secretsmanager_secret_version" "admin" {
  secret_id                = aws_secretsmanager_secret.s["first-admin-password"].id
  secret_string_wo         = ephemeral.random_password.admin.result
  secret_string_wo_version = 1
}
# Placeholder: with mail_provider = smtp, store the real password with "aws secretsmanager put-secret-value".
resource "aws_secretsmanager_secret_version" "smtp" {
  secret_id                = aws_secretsmanager_secret.s["smtp-password"].id
  secret_string_wo         = "not-set"
  secret_string_wo_version = 1
}
# Read back, so that the database and the connection string always get the same password.
ephemeral "aws_secretsmanager_secret_version" "db_password" {
  secret_id = aws_secretsmanager_secret_version.db_password.secret_id
}
resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id                = aws_secretsmanager_secret.s["database-url"].id
  secret_string_wo         = "postgresql://ppl:${ephemeral.aws_secretsmanager_secret_version.db_password.secret_string}@${aws_db_instance.main.endpoint}/ppl?sslmode=require&sslaccept=strict&connection_limit=10"
  secret_string_wo_version = 1
}

# --- PostgreSQL
resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.db[*].id
}
resource "aws_db_parameter_group" "main" {
  name_prefix = "${local.name}-"
  family      = "postgres16"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "1000"
  }
  lifecycle { create_before_destroy = true }
}
resource "aws_db_instance" "main" {
  identifier                      = local.name
  engine                          = "postgres"
  engine_version                  = "16"
  instance_class                  = var.db_instance_class
  allocated_storage               = 20
  max_allocated_storage           = 200
  storage_type                    = "gp3"
  storage_encrypted               = true
  kms_key_id                      = aws_kms_key.main.arn
  db_name                         = "ppl"
  username                        = "ppl"
  password_wo                     = ephemeral.aws_secretsmanager_secret_version.db_password.secret_string
  password_wo_version             = 1
  multi_az                        = var.db_multi_az
  publicly_accessible             = false
  db_subnet_group_name            = aws_db_subnet_group.main.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  parameter_group_name            = aws_db_parameter_group.main.name
  backup_retention_period         = var.db_backup_days
  copy_tags_to_snapshot           = true
  deletion_protection             = var.protect_data
  skip_final_snapshot             = !var.protect_data
  final_snapshot_identifier       = "${local.name}-final"
  performance_insights_enabled    = true
  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]
  auto_minor_version_upgrade      = true
}

# --- Documents
resource "aws_s3_bucket" "docs" {
  bucket = local.bucket
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_public_access_block" "docs" {
  bucket                  = aws_s3_bucket.docs.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_ownership_controls" "docs" {
  bucket = aws_s3_bucket.docs.id
  rule { object_ownership = "BucketOwnerEnforced" }
}
resource "aws_s3_bucket_versioning" "docs" {
  bucket = aws_s3_bucket.docs.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "docs" {
  bucket = aws_s3_bucket.docs.id
  rule {
    bucket_key_enabled = true
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.main.arn
    }
  }
}
resource "aws_s3_bucket_cors_configuration" "docs" {
  bucket = aws_s3_bucket.docs.id
  cors_rule {
    allowed_origins = ["https://${var.domain}"]
    allowed_methods = ["PUT", "GET"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"] # needed to complete a multipart upload
    max_age_seconds = 3000
  }
}
resource "aws_s3_bucket_lifecycle_configuration" "docs" {
  bucket = aws_s3_bucket.docs.id
  rule {
    id     = "unfinished-uploads"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 2 }
  }
  rule {
    id     = "archive"
    status = "Enabled"
    filter { prefix = "ppl/" }
    transition {
      days          = var.archive_after_days
      storage_class = "STANDARD_IA"
    }
  }
  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = var.noncurrent_version_days }
    expiration { expired_object_delete_marker = true }
  }
  depends_on = [aws_s3_bucket_versioning.docs]
}
data "aws_iam_policy_document" "docs" {
  statement {
    sid       = "TlsOnly"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.docs.arn, "${aws_s3_bucket.docs.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
  # The application trusts this tag, so nobody but GuardDuty may write it.
  statement {
    sid       = "OnlyGuardDutyWritesTheScanResult"
    effect    = "Deny"
    actions   = ["s3:PutObjectTagging", "s3:PutObjectVersionTagging"]
    resources = ["${aws_s3_bucket.docs.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "ArnNotEquals"
      variable = "aws:PrincipalArn"
      values   = [aws_iam_role.scan.arn]
    }
  }
}
resource "aws_s3_bucket_policy" "docs" {
  bucket     = aws_s3_bucket.docs.id
  policy     = data.aws_iam_policy_document.docs.json
  depends_on = [aws_s3_bucket_public_access_block.docs]
}

# --- GuardDuty Malware Protection for S3: scans each new object and tags it with the result
resource "aws_iam_role" "scan" {
  name = "${local.name}-malware-scan"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow", Action = "sts:AssumeRole",
    Principal = { Service = "malware-protection-plan.guardduty.amazonaws.com" }
    Condition = { StringEquals = { "aws:SourceAccount" = local.account } }
  }] })
}
data "aws_iam_policy_document" "scan" {
  statement {
    actions   = ["events:PutRule", "events:DeleteRule", "events:PutTargets", "events:RemoveTargets"]
    resources = ["arn:aws:events:${var.region}:${local.account}:rule/DO-NOT-DELETE-AmazonGuardDutyMalwareProtectionS3*"]
    condition {
      test     = "StringLike"
      variable = "events:ManagedBy"
      values   = ["malware-protection-plan.guardduty.amazonaws.com"]
    }
  }
  statement {
    actions   = ["events:DescribeRule", "events:ListTargetsByRule"]
    resources = ["arn:aws:events:${var.region}:${local.account}:rule/DO-NOT-DELETE-AmazonGuardDutyMalwareProtectionS3*"]
  }
  statement {
    actions   = ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObjectTagging", "s3:GetObjectTagging", "s3:PutObjectVersionTagging", "s3:GetObjectVersionTagging"]
    resources = ["${aws_s3_bucket.docs.arn}/*"]
  }
  statement {
    actions   = ["s3:PutBucketNotification", "s3:GetBucketNotification", "s3:ListBucket"]
    resources = [aws_s3_bucket.docs.arn]
  }
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.docs.arn}/malware-protection-resource-validation-object"]
  }
  statement {
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [aws_kms_key.main.arn]
    condition {
      test     = "StringLike"
      variable = "kms:ViaService"
      values   = ["s3.*.amazonaws.com"]
    }
  }
}
resource "aws_iam_role_policy" "scan" {
  role   = aws_iam_role.scan.id
  policy = data.aws_iam_policy_document.scan.json
}
resource "aws_guardduty_malware_protection_plan" "docs" {
  role = aws_iam_role.scan.arn
  protected_resource {
    s3_bucket { bucket_name = aws_s3_bucket.docs.id }
  }
  actions {
    tagging { status = "ENABLED" }
  }
  depends_on = [aws_iam_role_policy.scan]
}

# --- E-mail
resource "aws_sesv2_email_identity" "mail" {
  count          = var.mail_provider == "ses" ? 1 : 0
  email_identity = var.mail_domain
}

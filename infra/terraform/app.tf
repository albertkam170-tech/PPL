resource "aws_ecr_repository" "r" {
  for_each             = toset(["api", "web", "tools"])
  name                 = "${local.name}/${each.value}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}
resource "aws_ecr_lifecycle_policy" "r" {
  for_each   = aws_ecr_repository.r
  repository = each.value.name
  policy = jsonencode({ rules = [{ rulePriority = 1, description = "Keep 20 images", action = { type = "expire" }
  selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 } }] })
}
resource "aws_cloudwatch_log_group" "l" {
  for_each          = toset(["api", "web", "tools"])
  name              = "/${local.name}/${each.value}"
  retention_in_days = var.log_retention_days
}
resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

# --- IAM: ECS starts the containers with "execution"; only the API has rights of its own.
data "aws_iam_policy_document" "ecs" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account]
    }
  }
}
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}
resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "execution" {
  role = aws_iam_role.execution.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = [for s in aws_secretsmanager_secret.s : s.arn] },
    { Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.main.arn, Condition = { StringEquals = { "kms:ViaService" = "secretsmanager.${var.region}.amazonaws.com" } } },
  ] })
}
resource "aws_iam_role" "api" {
  name               = "${local.name}-api"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}
resource "aws_iam_role_policy" "api" {
  role = aws_iam_role.api.id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:GetObjectTagging"], Resource = "${aws_s3_bucket.docs.arn}/ppl/*" },
    { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.docs.arn },
    { Effect = "Allow", Action = ["kms:GenerateDataKey", "kms:Decrypt"], Resource = aws_kms_key.main.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } } },
    ], var.mail_provider == "ses" ? [
    { Effect = "Allow", Action = "ses:SendEmail", Resource = "*", Condition = { StringEquals = { "ses:FromAddress" = var.mail_from } } },
  ] : []) })
}

locals {
  secret = { for k, s in aws_secretsmanager_secret.s : k => s.arn }
  log = { for k, g in aws_cloudwatch_log_group.l : k => { logDriver = "awslogs", options = {
  "awslogs-group" = g.name, "awslogs-region" = var.region, "awslogs-stream-prefix" = k } } }
  api_env = {
    # The application has three deployed behaviours: an AWS development environment runs with the staging rules.
    NODE_ENV        = var.environment == "production" ? "production" : "staging"
    PORT            = "4100"
    APP_URL         = "https://${var.domain}"
    AWS_REGION      = var.region
    S3_BUCKET       = local.bucket
    MALWARE_SCANNER = "guardduty"
    MAIL_PROVIDER   = var.mail_provider
    MAIL_FROM       = "PPL System <${var.mail_from}>"
    SMTP_HOST       = "smtp.office365.com"
    SMTP_USER       = var.smtp_user
  }
}
resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.api.arn
  container_definitions = jsonencode([{
    name             = "api", image = "${aws_ecr_repository.r["api"].repository_url}:${var.image_tag}", essential = true
    portMappings     = [{ containerPort = 4100 }]
    environment      = [for k, v in local.api_env : { name = k, value = v }]
    secrets          = [{ name = "DATABASE_URL", valueFrom = local.secret["database-url"] }, { name = "JWT_SECRET", valueFrom = local.secret["jwt-secret"] }, { name = "SMTP_PASSWORD", valueFrom = local.secret["smtp-password"] }]
    linuxParameters  = { initProcessEnabled = true }
    logConfiguration = local.log["api"]
  }])
}
resource "aws_ecs_task_definition" "web" {
  family                   = "${local.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name             = "web", image = "${aws_ecr_repository.r["web"].repository_url}:${var.image_tag}", essential = true
    portMappings     = [{ containerPort = 3100 }]
    logConfiguration = local.log["web"]
  }])
}
# Runs migrations, and may read the source workbooks from import/ for the master data import.
resource "aws_iam_role" "tools" {
  name               = "${local.name}-tools"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}
resource "aws_iam_role_policy" "tools" {
  role = aws_iam_role.tools.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.docs.arn}/import/*" },
    { Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.main.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } } },
  ] })
}
# Run once per release, before the services: migrations and reference data.
resource "aws_ecs_task_definition" "tools" {
  family                   = "${local.name}-tools"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.tools.arn
  container_definitions = jsonencode([{
    name             = "tools", image = "${aws_ecr_repository.r["tools"].repository_url}:${var.image_tag}", essential = true
    environment      = [{ name = "SEED_ADMIN_USERNAME", value = "admin" }, { name = "AWS_REGION", value = var.region }]
    secrets          = [{ name = "DATABASE_URL", valueFrom = local.secret["database-url"] }, { name = "SEED_ADMIN_PASSWORD", valueFrom = local.secret["first-admin-password"] }]
    logConfiguration = local.log["tools"]
  }])
}

# --- Load balancer: one host name, /api goes to the API
resource "aws_lb" "main" {
  name                       = local.name
  load_balancer_type         = "application"
  subnets                    = aws_subnet.public[*].id
  security_groups            = [aws_security_group.alb.id]
  drop_invalid_header_fields = true
  enable_deletion_protection = var.protect_data
  depends_on                 = [aws_route_table_association.public]
}
resource "aws_lb_target_group" "t" {
  for_each             = { web = { port = 3100, path = "/login" }, api = { port = 4100, path = "/api/v1/health" } }
  name                 = "${local.name}-${each.key}"
  vpc_id               = aws_vpc.main.id
  target_type          = "ip"
  protocol             = "HTTP"
  port                 = each.value.port
  deregistration_delay = 30
  health_check {
    path              = each.value.path
    matcher           = "200"
    healthy_threshold = 2
    interval          = 15
  }
}
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  default_action {
    type = "redirect"
    redirect {
      protocol    = "HTTPS"
      port        = "443"
      status_code = "HTTP_301"
    }
  }
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = var.certificate_arn
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.t["web"].arn
  }
}
resource "aws_lb_listener_rule" "api" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.t["api"].arn
  }
  condition {
    path_pattern { values = ["/api/*"] }
  }
}
resource "aws_route53_record" "app" {
  count   = var.route53_zone_id == null ? 0 : 1
  zone_id = var.route53_zone_id
  name    = var.domain
  type    = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = true
  }
}

resource "aws_ecs_service" "s" {
  for_each                          = { api = { port = 4100, count = var.api_count.min }, web = { port = 3100, count = var.web_count } }
  name                              = each.key
  cluster                           = aws_ecs_cluster.main.id
  task_definition                   = each.key == "api" ? aws_ecs_task_definition.api.arn : aws_ecs_task_definition.web.arn
  desired_count                     = each.value.count
  launch_type                       = "FARGATE"
  health_check_grace_period_seconds = 60
  network_configuration {
    subnets         = aws_subnet.app[*].id
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.t[each.key].arn
    container_name   = each.key
    container_port   = each.value.port
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  lifecycle { ignore_changes = [desired_count] }
  depends_on = [aws_lb_listener.https, aws_lb_listener_rule.api, aws_iam_role_policy.execution, aws_secretsmanager_secret_version.database_url]
}
resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.s["api"].name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_count.min
  max_capacity       = var.api_count.max
}
resource "aws_appautoscaling_policy" "api" {
  name               = "cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}

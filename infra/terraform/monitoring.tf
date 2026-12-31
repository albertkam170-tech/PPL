resource "aws_sns_topic" "alarms" { name = "${local.name}-alarms" }
resource "aws_sns_topic_subscription" "mail" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}
resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "${local.name}-api-errors"
  log_group_name = aws_cloudwatch_log_group.l["api"].name
  pattern        = "{ $.level = \"error\" }"
  metric_transformation {
    name          = "ApiErrors"
    namespace     = local.name
    value         = "1"
    default_value = "0"
  }
}
locals {
  alb = { LoadBalancer = aws_lb.main.arn_suffix }
  db  = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  alarms = {
    api-errors   = { ns = local.name, metric = "ApiErrors", stat = "Sum", op = ">", at = 5, dims = {} }
    http-5xx     = { ns = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", stat = "Sum", op = ">", at = 10, dims = local.alb }
    slow         = { ns = "AWS/ApplicationELB", metric = "TargetResponseTime", stat = "Average", op = ">", at = 2, dims = local.alb }
    api-down     = { ns = "AWS/ApplicationELB", metric = "HealthyHostCount", stat = "Minimum", op = "<", at = 1, dims = merge(local.alb, { TargetGroup = aws_lb_target_group.t["api"].arn_suffix }) }
    web-down     = { ns = "AWS/ApplicationELB", metric = "HealthyHostCount", stat = "Minimum", op = "<", at = 1, dims = merge(local.alb, { TargetGroup = aws_lb_target_group.t["web"].arn_suffix }) }
    db-cpu       = { ns = "AWS/RDS", metric = "CPUUtilization", stat = "Average", op = ">", at = 80, dims = local.db }
    db-storage   = { ns = "AWS/RDS", metric = "FreeStorageSpace", stat = "Minimum", op = "<", at = 3000000000, dims = local.db }
    db-conns     = { ns = "AWS/RDS", metric = "DatabaseConnections", stat = "Maximum", op = ">", at = 120, dims = local.db }
    scan-threats = { ns = "AWS/GuardDuty/MalwareProtection", metric = "InfectedScanCount", stat = "Sum", op = ">", at = 0, dims = { "Malware Protection Plan Id" = aws_guardduty_malware_protection_plan.docs.id, "Resource Name" = aws_s3_bucket.docs.id } }
  }
}
resource "aws_cloudwatch_metric_alarm" "a" {
  for_each            = local.alarms
  alarm_name          = "${local.name}-${each.key}"
  namespace           = each.value.ns
  metric_name         = each.value.metric
  statistic           = each.value.stat
  comparison_operator = each.value.op == ">" ? "GreaterThanThreshold" : "LessThanThreshold"
  threshold           = each.value.at
  dimensions          = each.value.dims
  period              = 300
  evaluation_periods  = each.key == "scan-threats" ? 1 : 2
  treat_missing_data  = endswith(each.key, "-down") ? "breaching" : "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

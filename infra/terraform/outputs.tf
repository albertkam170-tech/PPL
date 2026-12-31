output "url" { value = "https://${var.domain}" }
output "load_balancer" { value = aws_lb.main.dns_name }
output "bucket" { value = aws_s3_bucket.docs.id }
output "repositories" { value = { for k, r in aws_ecr_repository.r : k => r.repository_url } }
output "cluster" { value = aws_ecs_cluster.main.name }
output "tools_task" { value = aws_ecs_task_definition.tools.family }
output "tools_network" {
  value = "awsvpcConfiguration={subnets=[${join(",", aws_subnet.app[*].id)}],securityGroups=[${aws_security_group.app.id}]}"
}
output "first_admin_password_secret" { value = aws_secretsmanager_secret.s["first-admin-password"].name }
output "ses_dkim_records" {
  description = "Create these CNAME records: <token>._domainkey.<mail domain> -> <token>.dkim.amazonses.com"
  value       = try(aws_sesv2_email_identity.mail[0].dkim_signing_attributes[0].tokens, [])
}

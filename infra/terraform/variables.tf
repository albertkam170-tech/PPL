variable "environment" {
  type = string
  validation {
    condition     = contains(["development", "staging", "production"], var.environment)
    error_message = "Use development, staging or production."
  }
}
variable "region" { type = string }
variable "domain" {
  type        = string
  description = "Public host name, e.g. ppl.example.com"
}
variable "certificate_arn" {
  type        = string
  description = "ACM certificate for the domain, in the same region"
}
variable "route53_zone_id" {
  type        = string
  default     = null
  description = "Creates the DNS record. Leave empty to create it elsewhere."
}
variable "image_tag" {
  type        = string
  description = "Tag of the images in ECR, e.g. a commit hash"
}
variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}
variable "nat_per_az" {
  type    = bool
  default = false
}
variable "db_instance_class" {
  type    = string
  default = "db.t4g.small"
}
variable "db_multi_az" {
  type    = bool
  default = false
}
variable "db_backup_days" {
  type    = number
  default = 7
}
variable "protect_data" {
  type        = bool
  default     = true
  description = "Deletion protection for the database and the load balancer"
}
variable "api_count" {
  type    = object({ min = number, max = number })
  default = { min = 1, max = 2 }
}
variable "web_count" {
  type    = number
  default = 1
}
variable "noncurrent_version_days" {
  type        = number
  default     = 365
  description = "How long S3 keeps replaced or deleted object versions. Set it to the document retention policy."
}
variable "archive_after_days" {
  type        = number
  default     = 180
  description = "Move documents to Standard-IA after this many days"
}
variable "mail_provider" {
  type    = string
  default = "ses"
  validation {
    condition     = contains(["ses", "smtp"], var.mail_provider)
    error_message = "Use ses or smtp."
  }
}
variable "mail_domain" {
  type        = string
  description = "Domain that sends the e-mail, e.g. example.com"
}
variable "mail_from" {
  type        = string
  description = "Address that sends the e-mail, e.g. ppl@example.com"
}
variable "smtp_user" {
  type        = string
  default     = ""
  description = "Microsoft 365 mailbox, only for mail_provider = smtp"
}
variable "alarm_email" { type = string }
variable "log_retention_days" {
  type    = number
  default = 90
}

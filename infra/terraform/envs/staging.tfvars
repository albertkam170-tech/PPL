# Replace the example.com names and the certificate before the first use. No secrets belong here.
environment     = "staging"
region          = "ap-southeast-3"
domain          = "ppl-staging.example.com"
certificate_arn = "arn:aws:acm:ap-southeast-3:000000000000:certificate/REPLACE"
mail_domain     = "example.com"
mail_from       = "ppl@example.com"
alarm_email     = "it@example.com"
db_backup_days  = 7

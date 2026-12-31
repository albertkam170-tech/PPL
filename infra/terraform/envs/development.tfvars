# Replace the example.com names and the certificate before the first use. No secrets belong here.
environment       = "development"
region            = "ap-southeast-3"
domain            = "ppl-dev.example.com"
certificate_arn   = "arn:aws:acm:ap-southeast-3:000000000000:certificate/REPLACE"
mail_domain       = "example.com"
mail_from         = "ppl@example.com"
alarm_email       = "it@example.com"
db_instance_class = "db.t4g.micro"
db_backup_days    = 1
protect_data      = false

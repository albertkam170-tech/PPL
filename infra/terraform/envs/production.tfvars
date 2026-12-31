# Replace the example.com names and the certificate before the first use. No secrets belong here.
environment       = "production"
region            = "ap-southeast-3"
domain            = "ppl.example.com"
certificate_arn   = "arn:aws:acm:ap-southeast-3:000000000000:certificate/REPLACE"
mail_domain       = "example.com"
mail_from         = "ppl@example.com"
alarm_email       = "it@example.com"
nat_per_az        = true
db_instance_class = "db.t4g.medium"
db_multi_az       = true
db_backup_days    = 35
api_count         = { min = 2, max = 6 }
web_count         = 2

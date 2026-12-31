# Deployment to AWS

Terraform in [infra/terraform](../infra/terraform) creates one complete environment: network, load balancer, ECS Fargate, RDS PostgreSQL 16, S3, KMS, Secrets Manager, GuardDuty malware scan, SES and CloudWatch alarms. Development, staging and production each have their own settings, state file and, preferably, AWS account.

## Before the first deployment

1. Install Docker, AWS CLI v2 and Terraform 1.11 or later. Sign in to the AWS account.
2. Create a private, versioned S3 bucket for the Terraform state, and put its name in `infra/terraform/envs/<environment>.backend.hcl`.
3. Request an ACM certificate for the host name, in the same region.
4. Fill in `infra/terraform/envs/<environment>.tfvars`. Replace every example.com name.
5. Check in the AWS console that the region offers GuardDuty Malware Protection for S3 and SES. The files are set to Jakarta (`ap-southeast-3`).
6. Agree the retention periods with the business: `noncurrent_version_days`, `db_backup_days` and `log_retention_days`.

## Deploy

```
infra/deploy.sh staging 1.0.0
```

The script builds and pushes the images, runs migrations and reference data in a one-off container, then updates the services. A failed migration stops the release. If new containers do not become healthy, ECS returns to the previous version. Use a new tag each time, because tags cannot be overwritten.

Migrations run while the old version still works. Keep them compatible with it: add first, remove in a later release.

## After the first deployment

1. Point the host name to the `load_balancer` output, unless you set `route53_zone_id`.
2. Create the CNAME records of the `ses_dkim_records` output, and ask AWS to move SES out of the sandbox.
3. Confirm the subscription e-mail for the alarms.
4. Read the first administrator password, sign in as `admin` and change it:

   ```
   aws secretsmanager get-secret-value --secret-id ppl-<environment>/first-admin-password --query SecretString --output text
   ```

5. Import the master data. Copy both workbooks to the `import/` folder of the bucket, then run the tools container. Delete the workbooks afterwards.

   ```
   aws s3 cp pic.xlsx s3://<bucket>/import/pic.xlsx
   aws s3 cp form.xlsx s3://<bucket>/import/form.xlsx
   aws ecs run-task --cluster ppl-<environment> --task-definition ppl-<environment>-tools --launch-type FARGATE \
     --network-configuration "<output tools_network>" \
     --overrides '{"containerOverrides":[{"name":"tools","command":["npx","tsx","scripts/import-master.ts","--pic","s3://<bucket>/import/pic.xlsx","--form","s3://<bucket>/import/form.xlsx"]}]}'
   ```

   The result is in the log group `/ppl-<environment>/tools`.

## Microsoft 365 instead of SES

Set `mail_provider = "smtp"`, `smtp_user` and `mail_from`, and store the password with `aws secretsmanager put-secret-value --secret-id ppl-<environment>/smtp-password`. The mailbox must allow authenticated SMTP. Restart the API service after a change of a secret.

## Operation

| Task | How |
|---|---|
| Logs | CloudWatch: `/ppl-<environment>/api`, `web`, `tools` |
| Health | `/api/v1/health` for the load balancer; `/api/v1/health/ready` also checks PostgreSQL and S3 |
| Go back | Run `terraform apply` with the previous `image_tag`. The database stays as it is |
| Restore the database | Restore the RDS snapshot to a new instance, then change the `database-url` secret |
| Recover a document | Every S3 object keeps earlier versions for `noncurrent_version_days` |

## Running elsewhere

Any host that runs containers will do, with PostgreSQL 16 and an S3 bucket. Set the variables in [apps/api/.env.example](../apps/api/.env.example). For scanning without GuardDuty, run ClamAV and set `MALWARE_SCANNER=clamav`.

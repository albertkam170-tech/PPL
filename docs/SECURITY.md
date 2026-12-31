# Security

| Subject | How |
|---|---|
| Passwords | bcrypt, at least 12 characters, locked after five failures, temporary passwords must be changed |
| Access token | 15 minutes, only in browser memory. Roles are read from the database on each request, so a change applies at once |
| Refresh token | httpOnly, SameSite=Strict cookie; stored as a hash; replaced on each use; reuse ends the session |
| Permissions | Checked per route, and per PPL: people see their own requests, those of their area and those they approve |
| Bucket | Private, TLS only, SSE-KMS, versioned. The browser gets only pre-signed URLs (upload 15 minutes, download 2 minutes) |
| AWS credentials | IAM role of the API container. The web application has no AWS rights and never receives keys |
| Uploads | Allowed extension and MIME type, maximum size, SHA-256, file signature, no Office macros, malware scan |
| Approved documents | Refused by the application and by database triggers |
| Database | Private subnets, reached only from the containers, TLS with certificate check, encrypted storage |
| Secrets | AWS Secrets Manager; not in the Terraform state |
| Audit log | Append-only (database trigger): sign-ins, decisions, configuration, and upload, view, download, replacement and deletion of files |

The API refuses to start in staging and production with the test scanner, a custom S3 endpoint, an address without HTTPS, a database connection without certificate check, or without a mail provider.

## IAM rights of the API

`GetObject`, `PutObject`, `DeleteObject`, `AbortMultipartUpload` and `GetObjectTagging` on `ppl/*`; `ListBucket` on the bucket; the KMS key through S3; `ses:SendEmail` from one address. The API cannot write object tags. Only GuardDuty can, because the application trusts the scan tag.

## Known limits

- There is no multi-factor sign-in or Microsoft single sign-on.
- The application uses the database owner account. Triggers protect history against mistakes in the application, not against someone with that password.
- A pre-signed URL works for anyone who has it until it expires.
- GuardDuty cannot scan password-protected files. They get an error status and block the submission.

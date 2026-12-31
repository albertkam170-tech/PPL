# Architecture

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| L[Load balancer]
  L -->|/| W[Next.js]
  L -->|/api| A[NestJS API]
  A --> P[(PostgreSQL / RDS)]
  A -->|IAM role| S[(Private S3 bucket)]
  B -->|pre-signed URL| S
  G[GuardDuty] -->|scan result tag| S
  A --> M[SES or Microsoft 365]
```

The browser knows one address. In development Next.js forwards `/api` to the API; in AWS the load balancer does.

## API layers

Controller (validation, permission) → service (rules, transactions) → repository (Prisma). `S3Service` is the only class that talks to S3.

## From workbook to application

| Workbook | Application |
|---|---|
| 11 PPL form sheets | PPL types with a published form template, seeded from `prisma/definitions.ts` |
| Flow approval | Published workflow versions, and approvers in `ppl_approver_mappings` |
| PIC AREA | Zones, regions, cities and `pic_areas` (ASM and ASS per city) |
| Tax list | `tax_objects` |

## Dynamic forms

A template has fields in three sections: header, detail lines and schedule lines. Values are stored as JSONB, while amounts, brands, outlets and cities are columns. Formulas are parsed by a small expression parser (no `eval`), and the same code runs in the browser and in the API. The API always calculates again.

A field can be marked as amount, monthly cost, target sales or average sales. That is how budget and cost ratio are found in any form.

Templates are versioned: draft → published → archived. A PPL keeps the version it started with.

## Workflow

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> IN_APPROVAL: submit
  IN_APPROVAL --> REVISION_REQUIRED: request revision
  REVISION_REQUIRED --> IN_APPROVAL: submit again, from step 1
  IN_APPROVAL --> APPROVED: last step approves
  IN_APPROVAL --> REJECTED: reject
  IN_APPROVAL --> CANCELLED: cancel
  REVISION_REQUIRED --> CANCELLED: cancel
```

At submission the API fixes the steps and the approvers. Each step says where its approver comes from (the ASM of the city, the approver list or a fixed person), from which amount it applies, how long it may take, and whether a vacant position is skipped or blocks the submission. The most specific approver wins: city, region, zone, everywhere. The last step is never skipped, and nobody approves their own request.

A decision locks the PPL row, so two simultaneous decisions cannot both count.

## Documents

Object key: `ppl/{year}/{ppl_type}/{ppl_number}/{category}/{uuid}.{extension}`. The key, bucket, version, size, MIME type and SHA-256 are in `file_objects`.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant S as S3
  B->>A: name, type, size, SHA-256
  A->>A: check permission, type and size; save as PENDING
  A-->>B: pre-signed URL (multipart from 10 MB)
  B->>S: upload
  B->>A: confirm
  A->>S: read the object
  A->>A: check size, SHA-256, file signature, malware
  A->>A: one transaction: file VERIFIED, attachment, audit log
```

- If a check fails, the object is deleted and the reason is recorded.
- If the registration fails or the browser never confirms, the file stays PENDING. A job removes the object and the row's reservation after the URL has expired.
- A replacement is a new version; the earlier one stays available.
- With GuardDuty, the scan result arrives later as an object tag. Until then the file cannot be opened, and the PPL cannot be submitted.
- On final approval every document is locked and an approval PDF is stored. Database triggers refuse later changes. Claim documents can still be added.

## Background jobs

E-mail (20 seconds), scan results and approval PDFs (30 seconds), orphan files (10 minutes), reminders (hourly) and old sessions (daily). Each job takes a PostgreSQL advisory lock, so several API containers can run them safely.

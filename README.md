# PPL Management System

Web application for PPL (Pengajuan Promosi Lokal) requests: dynamic forms, approval workflows, documents, realisation and reports.

| Part | Folder | Technology |
|---|---|---|
| Web application | [apps/web](apps/web) | Next.js App Router, React, Tailwind, Shadcn/UI, React Hook Form, Zod, TanStack Table |
| API | [apps/api](apps/api) | NestJS, Prisma, PostgreSQL, AWS SDK v3 |
| Shared rules | [packages/shared](packages/shared) | Zod schemas, form and formula engine, used by both |
| AWS | [infra](infra) | Terraform, deployment script |

Documentation: [architecture](docs/ARCHITECTURE.md), [ERD](docs/ERD.md), [API](docs/API.md), [security](docs/SECURITY.md), [deployment](docs/DEPLOYMENT.md).

## Set up a development machine

You need Node.js 22 and either Docker or the PostgreSQL 16 programs.

1. Install the packages: `npm install`
2. Copy `apps/api/.env.example` to `apps/api/.env`. Fill in `JWT_SECRET` (the file shows the command) and `SEED_ADMIN_PASSWORD` (at least 12 characters, with upper case, lower case and a digit).
3. Start PostgreSQL on port 5434: `npm run dev:db`, or with Docker `docker compose up -d db`.
4. Build and create the database:

   ```
   npm run build
   npm run db:migrate
   npm run db:seed
   ```

5. Import areas, people and approvers from the source workbooks. Add `--dry-run` to only check them.

   ```
   npm run import:master -- --pic "<path>/PIC AREA_VERSION 1_UPDATE 12 NOVEMBER 2026 (1).xlsx" --form "<path>/UPDATE OKTOBER 2026 -  Form PPL PT Ore International Distribution - INC FLOW APPROVAL 1.xlsx"
   ```

6. Start three terminals: `npm run dev:s3`, `npm run dev:api` and `npm run dev:web`.
7. Open http://localhost:3100 and sign in as `admin` with the password of step 2. You must change it at once.
8. Under **Users & roles**, set a password for each person who may sign in. Imported people have none, so they cannot sign in before that.

`dev:s3` is an S3 emulator for development. To use a real bucket, empty `S3_ENDPOINT` and the two keys in `.env`, set `S3_FORCE_PATH_STYLE=false`, `S3_BUCKET` and `AWS_REGION`, and use an AWS profile. The bucket needs the CORS rule in [infra/terraform/data.tf](infra/terraform/data.tf).

Keep `MAIL_PROVIDER=log` in development: the imported accounts have real e-mail addresses.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Formulas; the API against a real PostgreSQL database (`ppl_test`, wiped each run) and the S3 emulator |
| `npm run test:e2e` | The main journey in Edge or Chrome against the production build (`ppl_e2e`, wiped each run). Set `E2E_BROWSER=chrome` for Chrome |
| `npm run typecheck` | TypeScript in all packages |

## Common changes

- **A new form field, PPL type, approval step or approver**: use the administration screens. No code change is needed.
- **A change of the database**: edit `apps/api/prisma/schema.prisma`, run `npm run db:migrate -w @ppl/api -- --name <what>` after stopping the API, then `npm run docs:erd`.
- **A change of the API**: run `npm run docs:api` to update `docs/openapi.json`.

/** Reference configuration. Safe to run again: it never overwrites what administrators changed. */
import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { DEFAULT_SETTINGS, PERMISSIONS, passwordSchema, validateFormulas } from '@ppl/shared';
import { BRANDS, PPL_TYPES, ROLES, TAX_OBJECTS } from './definitions';

export async function seed(db: PrismaClient, admin?: { username: string; password: string }) {
  for (const [code, description] of Object.entries(PERMISSIONS)) await db.permission.upsert({ where: { code }, create: { code, description }, update: { description } });
  const perms = new Map((await db.permission.findMany()).map((p) => [p.code, p.id]));
  for (const r of ROLES) {
    if (await db.role.findUnique({ where: { code: r.code } })) continue;
    await db.role.create({ data: { code: r.code, name: r.name, permissions: { create: r.permissions.map((p) => ({ permissionId: perms.get(p)! })) } } });
  }
  const roles = new Map((await db.role.findMany()).map((r) => [r.code, r]));
  await db.brand.createMany({ data: BRANDS.map(([code, name]) => ({ code, name })), skipDuplicates: true });
  await db.taxObject.createMany({ data: TAX_OBJECTS.map((t, i) => ({ ...t, sortOrder: i })), skipDuplicates: true });
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) await db.systemSetting.upsert({ where: { key }, create: { key, value }, update: {} });

  for (const [i, t] of PPL_TYPES.entries()) {
    for (const s of ['HEADER', 'DETAIL', 'SCHEDULE']) {
      const errs = validateFormulas(t.fields.filter((f) => f.section === s));
      if (errs.length) throw new Error(`${t.code}: ${errs.join('; ')}`);
    }
    if (await db.pplType.findUnique({ where: { code: t.code } })) continue;
    const now = new Date();
    await db.pplType.create({
      data: {
        code: t.code, numberCode: t.numberCode, name: t.name, vatApplicable: !!t.vat, sortOrder: i,
        sequence: { create: {} },
        templates: { create: {
          version: 1, name: `PPL ${t.name}`, status: 'PUBLISHED', publishedAt: now,
          sections: t.sections as unknown as Prisma.InputJsonValue, requiredAttachments: t.requiredAttachments ?? [], claimTerms: t.claimTerms,
          fields: { create: t.fields.map(({ options, ...f }, n) => ({ ...f, options: options ?? undefined, sortOrder: n })) },
        } },
        workflow: { create: { name: `Flow approval ${t.name}`, versions: { create: {
          version: 1, status: 'PUBLISHED', publishedAt: now,
          steps: { create: t.flow.map((code, n) => ({
            sequence: n + 1, name: roles.get(code)!.name, roleId: roles.get(code)!.id,
            approverSource: code === 'ASM' ? 'PIC_MANAGER' as const : 'MAPPING' as const,
            // Vacant regional positions are passed over and recorded; head-office steps are never skipped.
            vacantPolicy: code === 'ASM' || code === 'RSM' ? 'SKIP' as const : 'BLOCK' as const,
          })) },
        } } } },
      },
    });
  }
  if (admin && !(await db.userRole.findFirst({ where: { role: { code: 'ADMIN' } } }))) {
    const password = passwordSchema.parse(admin.password);
    await db.user.create({ data: { username: admin.username.toLowerCase(), fullName: 'System Administrator', passwordHash: await bcrypt.hash(password, 12), roles: { create: { roleId: roles.get('ADMIN')!.id } } } });
    console.log(`Administrator "${admin.username}" created. The password must be changed at first sign-in.`);
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed.ts')) {
  const db = new PrismaClient();
  const { SEED_ADMIN_USERNAME: username, SEED_ADMIN_PASSWORD: password } = process.env;
  seed(db, username && password ? { username, password } : undefined)
    .then(() => console.log('Seed complete'))
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(() => db.$disconnect());
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { pplFilterSchema } from '@ppl/shared';
import { PrismaService, Repository, Tx } from '../common/prisma.service';
import type { AuthUser } from '../common/http';

const person = { select: { id: true, fullName: true } } as const;
export const fullInclude = {
  pplType: true, template: { include: { fields: { orderBy: { sortOrder: 'asc' } } } }, city: { include: { region: { include: { zone: true } } } },
  requester: person, taxObject: true, previousPpl: { select: { id: true, pplNumber: true } },
  details: { orderBy: [{ section: 'asc' }, { lineNo: 'asc' }], include: { city: true, outlet: true, brand: true } },
  budgets: { include: { brand: true }, orderBy: { plannedAmount: 'desc' } },
  instances: { orderBy: { revisionNo: 'desc' }, include: { steps: { orderBy: { sequence: 'asc' }, include: { approver: person, approvals: { orderBy: { createdAt: 'asc' }, include: { approver: person } } } } } },
  attachments: { where: { deletedAt: null }, orderBy: [{ category: 'asc' }, { groupId: 'asc' }, { version: 'desc' }], include: { file: { include: { uploader: person } } } },
  revisions: { orderBy: { revisionNo: 'desc' }, select: { revisionNo: true, submittedAt: true, user: person } },
} satisfies Prisma.PplHeaderInclude;
export type FullPpl = Prisma.PplHeaderGetPayload<{ include: typeof fullInclude }>;
export type PplFilter = z.output<typeof pplFilterSchema>;
/** Dates from the filter are calendar days in Jakarta (UTC+7). */
export const dayRange = (from?: string, to?: string) => from || to ? {
  ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000) } : {}),
} : undefined;

@Injectable()
export class PplRepository extends Repository {
  constructor(p: PrismaService) { super(p); }

  /** Who may see which PPL: own requests, requests in one's area, and requests one approves. */
  visible(u: AuthUser): Prisma.PplHeaderWhereInput {
    if (u.permissions.has('ppl.read.all')) return { deletedAt: null };
    return { deletedAt: null, OR: [
      { requesterId: u.id },
      { status: { not: 'DRAFT' }, city: { picArea: { OR: [{ managerId: u.id }, { supervisorId: u.id }] } } },
      { instances: { some: { steps: { some: { approverId: u.id } } } } },
    ] };
  }
  filter(u: AuthUser, q: PplFilter): Prisma.PplHeaderWhereInput {
    const like = q.search ? { contains: q.search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : null;
    return { AND: [this.visible(u), {
      status: q.status, pplTypeId: q.pplTypeId, cityId: q.cityId, createdAt: dayRange(q.from, q.to),
      ...(q.mine === 'true' ? { requesterId: u.id } : {}),
      ...(q.regionId || q.zoneId ? { city: { regionId: q.regionId, ...(q.zoneId ? { region: { zoneId: q.zoneId } } : {}) } } : {}),
      ...(q.brandId ? { budgets: { some: { brandId: q.brandId } } } : {}),
      ...(like ? { OR: [{ pplNumber: like }, { title: like }, { requester: { fullName: like } }, { details: { some: { OR: [{ outletName: like }, { outlet: { OR: [{ name: like }, { code: like }] } }] } } }] } : {}),
    }] };
  }
  list(where: Prisma.PplHeaderWhereInput, o: { orderBy?: Prisma.PplHeaderOrderByWithRelationInput[]; skip?: number; take?: number }) {
    return this.prisma.pplHeader.findMany({ where, orderBy: o.orderBy ?? [{ createdAt: 'desc' }], skip: o.skip, take: o.take, select: {
      id: true, pplNumber: true, title: true, status: true, revisionNo: true, amount: true, vatAmount: true, totalAmount: true, targetSales: true, costRatio: true, createdAt: true, submittedAt: true, completedAt: true, periodStart: true, periodEnd: true,
      pplType: { select: { code: true, name: true } }, city: { select: { name: true, region: { select: { name: true, zone: { select: { name: true } } } } } }, requester: person,
      budgets: { select: { actualAmount: true, brand: { select: { name: true } } } },
      instances: { where: { status: 'RUNNING' }, select: { steps: { where: { status: 'PENDING' }, select: { name: true, dueAt: true, approver: person } } } },
    } });
  }
  count(where: Prisma.PplHeaderWhereInput) { return this.prisma.pplHeader.count({ where }); }

  /** Answers "not found" for a hidden PPL too, so its existence is not revealed. */
  async findVisible(id: string, u: AuthUser, tx?: Tx) {
    const p = await this.db(tx).pplHeader.findFirst({ where: { AND: [{ id }, this.visible(u)] }, include: { pplType: true } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'PPL not found' });
    return p;
  }
  full(id: string, tx?: Tx): Promise<FullPpl> { return this.db(tx).pplHeader.findFirstOrThrow({ where: { id, deletedAt: null }, include: fullInclude }); }

  /** Row lock: submissions, decisions and attachment changes on one PPL run one after another. */
  async lock(id: string, tx: Tx) {
    await tx.$queryRaw`SELECT id FROM ppl_headers WHERE id = ${id}::uuid FOR UPDATE`;
    const p = await tx.pplHeader.findFirst({ where: { id, deletedAt: null } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'PPL not found' });
    return p;
  }
  async nextNumber(pplTypeId: string, tx: Tx) {
    const [r] = await tx.$queryRaw<{ prefix: string; number_code: string; last_value: number }[]>`
      UPDATE ppl_number_sequences s SET last_value = last_value + 1, updated_at = now() FROM ppl_types t
      WHERE s.ppl_type_id = ${pplTypeId}::uuid AND t.id = s.ppl_type_id RETURNING s.prefix, t.number_code, s.last_value`;
    if (!r) throw new Error('This PPL type has no number sequence');
    return `${r.prefix}-${r.number_code}-${String(r.last_value).padStart(6, '0')}`;
  }
  publishedTemplate(pplTypeId: string, tx?: Tx) { return this.db(tx).pplTemplate.findFirst({ where: { pplTypeId, status: 'PUBLISHED', pplType: { isActive: true, deletedAt: null } }, include: { fields: { orderBy: { sortOrder: 'asc' } }, pplType: true } }); }
  publishedWorkflow(pplTypeId: string, tx?: Tx) { return this.db(tx).pplWorkflowVersion.findFirst({ where: { status: 'PUBLISHED', workflow: { pplTypeId } }, include: { steps: { orderBy: { sequence: 'asc' } } } }); }
  areaOf(cityId: string, tx?: Tx) { return this.db(tx).city.findUnique({ where: { id: cityId }, include: { picArea: true, region: true } }); }
}

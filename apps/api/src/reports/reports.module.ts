import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { pplFilterSchema } from '@ppl/shared';
import { Actor, Can, CurrentActor, ZQuery } from '../common/http';
import { PrismaService } from '../common/prisma.service';
import { PplRepository, type PplFilter } from '../ppl/ppl.repository';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService, private readonly ppls: PplRepository) {}
  /** All figures cover only what the user may see. Money counts from submission on; drafts are left out. */
  async dashboard(q: PplFilter, a: Actor) {
    const where = this.ppls.filter(a.user, q);
    const ids = (await this.prisma.pplHeader.findMany({ where, select: { id: true } })).map((r) => r.id);
    const [status, waiting, overdue] = await Promise.all([
      this.prisma.pplHeader.groupBy({ by: ['status'], where: { id: { in: ids } }, _count: true, _sum: { totalAmount: true } }),
      this.prisma.pplWorkflowInstanceStep.count({ where: { approverId: a.user.id, status: 'PENDING' } }),
      this.prisma.pplWorkflowInstanceStep.count({ where: { status: 'PENDING', dueAt: { lt: new Date() }, instance: { pplId: { in: ids } } } }),
    ]);
    if (!ids.length) return { status, waiting, overdue: 0, approved: { count: 0, budget: 0, actual: 0 }, monthly: [], byType: [], byRegion: [], byBrand: [], turnaround: [] };
    const scope = Prisma.sql`h.id = ANY(${ids}::uuid[])`;
    type Row = { name: string; count: number; proposed: number; approved: number; actual: number };
    // Costs of one PPL are first added up per PPL, so joining the budgets never counts a PPL twice.
    const by = (label: Prisma.Sql) => this.prisma.$queryRaw<Row[]>`
      SELECT ${label} AS name, count(*)::int AS count, sum(h.total_amount)::float8 AS proposed,
             coalesce(sum(b.approved), 0)::float8 AS approved, coalesce(sum(b.actual), 0)::float8 AS actual
      FROM ppl_headers h JOIN ppl_types t ON t.id = h.ppl_type_id JOIN cities c ON c.id = h.city_id JOIN regions r ON r.id = c.region_id
      LEFT JOIN LATERAL (SELECT sum(approved_amount) approved, sum(actual_amount) actual FROM ppl_budgets WHERE ppl_id = h.id) b ON true
      WHERE ${scope} AND h.submitted_at IS NOT NULL GROUP BY 1 ORDER BY proposed DESC`;
    const [approved, monthly, byType, byRegion, byBrand, turnaround] = await Promise.all([
      this.prisma.$queryRaw<{ count: number; budget: number; actual: number }[]>`SELECT count(DISTINCT h.id)::int AS count, coalesce(sum(b.approved_amount), 0)::float8 AS budget, coalesce(sum(b.actual_amount), 0)::float8 AS actual FROM ppl_headers h LEFT JOIN ppl_budgets b ON b.ppl_id = h.id WHERE ${scope} AND h.status = 'APPROVED'`,
      this.prisma.$queryRaw`SELECT to_char(h.submitted_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month, count(*)::int AS count, sum(h.total_amount)::float8 AS proposed, coalesce(sum(h.total_amount) FILTER (WHERE h.status = 'APPROVED'), 0)::float8 AS approved FROM ppl_headers h WHERE ${scope} AND h.submitted_at IS NOT NULL GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
      by(Prisma.sql`t.name`), by(Prisma.sql`r.name`),
      this.prisma.$queryRaw`SELECT coalesce(br.name, 'Tanpa brand') AS name, count(DISTINCT h.id)::int AS count, sum(b.total_amount)::float8 AS proposed, coalesce(sum(b.approved_amount), 0)::float8 AS approved, coalesce(sum(b.actual_amount), 0)::float8 AS actual FROM ppl_budgets b JOIN ppl_headers h ON h.id = b.ppl_id LEFT JOIN brands br ON br.id = b.brand_id WHERE ${scope} AND h.submitted_at IS NOT NULL GROUP BY 1 ORDER BY proposed DESC`,
      this.prisma.$queryRaw`SELECT s.name, count(*)::int AS count, avg(extract(epoch FROM s.acted_at - s.activated_at) / 3600)::float8 AS hours, count(*) FILTER (WHERE s.acted_at > s.due_at)::int AS late FROM ppl_workflow_instance_steps s JOIN ppl_workflow_instances i ON i.id = s.instance_id JOIN ppl_headers h ON h.id = i.ppl_id WHERE ${scope} AND s.activated_at IS NOT NULL AND s.status IN ('APPROVED', 'REJECTED', 'REVISION') GROUP BY 1 ORDER BY hours DESC`,
    ]);
    return { status, waiting, overdue, approved: approved[0], monthly: (monthly as unknown[]).reverse(), byType, byRegion, byBrand, turnaround };
  }
}
@ApiTags('Reports') @ApiBearerAuth() @Controller('reports')
export class ReportsController {
  constructor(private readonly s: ReportsService) {}
  @Get('dashboard') @Can('report.view') dashboard(@ZQuery(pplFilterSchema) q: z.output<typeof pplFilterSchema>, @CurrentActor() a: Actor) { return this.s.dashboard(q, a); }
}
@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}

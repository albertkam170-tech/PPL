import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import {
  CLAIM_CATEGORIES, computeRow, computeTotals, EDITABLE_STATUSES, fieldsSchema, rowAmount, rowSemantic, roundTo, ATTACHMENT_CATEGORIES,
  type AttachmentCategory, type FormField, type PplCreateInput, type PplUpdateInput, type SectionConfig, type TemplateSections, type pplQuerySchema, type realisationSchema,
} from '@ppl/shared';
import { fail, page, ValidationFailed, zodErrors, type Actor, type AuthUser } from '../common/http';
import { PrismaService, Tx } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { PplRepository, type FullPpl } from './ppl.repository';
import { WorkflowEngine } from './workflow.engine';

type Template = NonNullable<Awaited<ReturnType<PplRepository['publishedTemplate']>>>;
type Body = Omit<PplUpdateInput, 'lockVersion'>;
type Issue = { path: string; message: string };
export const toFields = (rows: Template['fields']): FormField[] => rows.map((f) => ({
  key: f.key, label: f.label, section: f.section, type: f.type, required: f.required, options: f.options as string[] | null, formula: f.formula,
  format: f.format as FormField['format'], semantic: f.semantic, helpText: f.helpText, min: f.min?.toNumber() ?? null, max: f.max?.toNumber() ?? null, sortOrder: f.sortOrder,
}));
const date = (s?: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class PplService {
  constructor(private readonly prisma: PrismaService, private readonly repo: PplRepository, private readonly engine: WorkflowEngine, private readonly audit: AuditService, private readonly settings: SettingsService) {}

  // ----- Reading -----
  async list(q: z.output<typeof pplQuerySchema>, u: AuthUser) {
    const where = this.repo.filter(u, q);
    const [items, total] = await Promise.all([
      this.repo.list(where, { orderBy: [{ [q.sort]: q.sort === 'submittedAt' ? { sort: q.order, nulls: 'last' } : q.order }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.repo.count(where)]);
    return page(items, total, q);
  }
  async inbox(u: AuthUser, q: { page: number; pageSize: number }) {
    const where: Prisma.PplHeaderWhereInput = { deletedAt: null, status: 'IN_APPROVAL', instances: { some: { status: 'RUNNING', steps: { some: { status: 'PENDING', approverId: u.id } } } } };
    const [items, total] = await Promise.all([this.repo.list(where, { orderBy: [{ submittedAt: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.repo.count(where)]);
    return page(items, total, q);
  }
  async get(id: string, u: AuthUser) {
    await this.repo.findVisible(id, u);
    const p = await this.repo.full(id);
    const mine = p.requesterId === u.id;
    const pending = p.instances.find((i) => i.status === 'RUNNING')?.steps.find((s) => s.status === 'PENDING');
    const editable = mine && EDITABLE_STATUSES.includes(p.status);
    const claim = p.status === 'APPROVED' && (mine || u.permissions.has('ppl.realisation'));
    return { ...p, can: {
      edit: editable, submit: editable, delete: editable && !p.submittedAt, cancel: mine && !!p.submittedAt && (editable || p.status === 'IN_APPROVAL'),
      decide: p.status === 'IN_APPROVAL' && pending?.approverId === u.id && u.permissions.has('ppl.approve'),
      realise: p.status === 'APPROVED' && u.permissions.has('ppl.realisation'), reassign: p.status === 'IN_APPROVAL' && u.permissions.has('workflow.manage'),
      attachCategories: editable ? Object.keys(ATTACHMENT_CATEGORIES).filter((c) => c !== 'approval-document') : claim ? CLAIM_CATEGORIES : [],
    } };
  }
  async revision(id: string, no: number, u: AuthUser) {
    await this.repo.findVisible(id, u);
    return this.prisma.pplRevision.findUniqueOrThrow({ where: { pplId_revisionNo: { pplId: id, revisionNo: no } }, include: { user: { select: { id: true, fullName: true } } } });
  }
  /** Cities in which the user may raise a request: those the user covers as ASM or ASS. */
  myCities(u: AuthUser) {
    return this.prisma.city.findMany({ where: { picArea: { OR: [{ managerId: u.id }, { supervisorId: u.id }] } }, orderBy: { name: 'asc' }, select: { id: true, name: true, regionId: true, region: { select: { name: true } } } });
  }

  // ----- Writing -----
  async create(b: PplCreateInput, actor: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const tpl = await this.repo.publishedTemplate(b.pplTypeId, tx);
      if (!tpl) throw fail.conflict('NO_TEMPLATE', 'This PPL type has no published form');
      const c = await this.content(b, tpl, actor.user, null, tx);
      const p = await tx.pplHeader.create({ data: { ...c.header, pplNumber: await this.repo.nextNumber(b.pplTypeId, tx), pplTypeId: b.pplTypeId, templateId: tpl.id, requesterId: actor.user.id, createdBy: actor.user.id, updatedBy: actor.user.id } });
      await this.replaceLines(p.id, c, actor, tx);
      await this.audit.log(actor, 'PPL_CREATE', 'ppl_headers', p.id, { pplNumber: p.pplNumber }, tx);
      return { id: p.id, pplNumber: p.pplNumber, lockVersion: p.lockVersion };
    }, { timeout: 15_000 });
  }
  async update(id: string, { lockVersion, ...b }: PplUpdateInput, actor: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.owned(id, actor, tx);
      if (p.lockVersion !== lockVersion) throw fail.conflict('STALE', 'This PPL was changed in another window. Reload the page and try again.');
      const tpl = await this.templateOf(p.templateId, tx);
      const c = await this.content(b, tpl, actor.user, id, tx);
      const saved = await tx.pplHeader.update({ where: { id }, data: { ...c.header, updatedBy: actor.user.id, lockVersion: { increment: 1 } } });
      await this.replaceLines(id, c, actor, tx);
      await this.audit.log(actor, 'PPL_UPDATE', 'ppl_headers', id, { before: { title: p.title, totalAmount: p.totalAmount }, after: { title: saved.title, totalAmount: saved.totalAmount } }, tx);
      return { id, pplNumber: p.pplNumber, lockVersion: saved.lockVersion };
    }, { timeout: 15_000 });
  }

  async submit(id: string, actor: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.owned(id, actor, tx);
      const tpl = await this.templateOf(p.templateId, tx);
      const full = await this.repo.full(id, tx);
      const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
      // The stored draft is validated again, with the strict rules and the current VAT rate.
      const body: Body = {
        title: p.title, cityId: p.cityId, background: p.background, purpose: p.purpose, notes: p.notes, periodStart: iso(p.periodStart), periodEnd: iso(p.periodEnd),
        taxObjectId: p.taxObjectId, previousPplId: p.previousPplId, headerData: p.headerData as Record<string, unknown>,
        lines: full.details.map((l) => ({ section: l.section as 'DETAIL' | 'SCHEDULE', cityId: l.cityId, outletId: l.outletId, brandId: l.brandId, outletName: l.outletName, data: l.data as Record<string, unknown> })),
      };
      const c = await this.content(body, tpl, actor.user, id, tx, 'submit');
      const issues = this.checkAttachments(full, tpl);
      if (issues.length) throw new ValidationFailed(issues, 'The attachments are not complete');
      const revisionNo = p.submittedAt ? p.revisionNo + 1 : 0;
      await this.replaceLines(id, c, actor, tx);
      const saved = await tx.pplHeader.update({ where: { id }, data: { ...c.header, status: 'IN_APPROVAL', revisionNo, submittedAt: new Date(), lockVersion: { increment: 1 }, updatedBy: actor.user.id } });
      const snap = await this.repo.full(id, tx);
      await tx.pplRevision.create({ data: { pplId: id, revisionNo, submittedBy: actor.user.id, snapshot: json(JSON.parse(JSON.stringify(this.snapshot(snap)))) } });
      await this.engine.start(saved, actor, tx);
      await this.audit.log(actor, revisionNo ? 'PPL_RESUBMIT' : 'PPL_SUBMIT', 'ppl_headers', id, { pplNumber: p.pplNumber, revisionNo, totalAmount: saved.totalAmount }, tx);
    }, { timeout: 20_000 });
  }
  async decide(id: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION', comment: string | null, actor: Actor) {
    await this.repo.findVisible(id, actor.user);
    await this.prisma.$transaction(async (tx) => this.engine.decide(await this.repo.lock(id, tx), decision, comment, actor, tx), { timeout: 15_000 });
  }
  async cancel(id: string, reason: string, actor: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.repo.lock(id, tx);
      if (p.requesterId !== actor.user.id) throw fail.forbidden('Only the requester can cancel this PPL');
      if (!p.submittedAt || !['IN_APPROVAL', 'REVISION_REQUIRED'].includes(p.status)) throw fail.conflict('BAD_STATUS', 'This PPL can no longer be cancelled');
      await this.engine.cancel(id, tx);
      await tx.pplHeader.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: reason, completedAt: new Date(), lockVersion: { increment: 1 }, updatedBy: actor.user.id } });
      await this.audit.log(actor, 'PPL_CANCEL', 'ppl_headers', id, { reason }, tx);
    });
  }
  async remove(id: string, actor: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.owned(id, actor, tx);
      if (p.submittedAt) throw fail.conflict('BAD_STATUS', 'A submitted PPL cannot be deleted. Cancel it instead.');
      await tx.pplHeader.update({ where: { id }, data: { deletedAt: new Date(), updatedBy: actor.user.id } });
      await this.audit.log(actor, 'PPL_DELETE', 'ppl_headers', id, { pplNumber: p.pplNumber }, tx);
    });
  }
  async realise(id: string, b: z.output<typeof realisationSchema>, actor: Actor) {
    await this.repo.findVisible(id, actor.user);
    await this.prisma.$transaction(async (tx) => {
      const p = await this.repo.lock(id, tx);
      if (p.status !== 'APPROVED') throw fail.conflict('BAD_STATUS', 'Realised cost can be recorded only for an approved PPL');
      const before = await tx.pplBudget.findMany({ where: { pplId: id }, select: { id: true, actualAmount: true } });
      for (const x of b.budgets) {
        const n = await tx.pplBudget.updateMany({ where: { id: x.id, pplId: id }, data: { actualAmount: x.actualAmount, updatedBy: actor.user.id } });
        if (!n.count) throw fail.bad('BAD_BUDGET', 'A budget line does not belong to this PPL');
      }
      await tx.pplHeader.update({ where: { id }, data: { hoRemarks: b.hoRemarks, lockVersion: { increment: 1 }, updatedBy: actor.user.id } });
      await this.audit.log(actor, 'PPL_REALISATION', 'ppl_headers', id, { before: { hoRemarks: p.hoRemarks, budgets: before }, after: b }, tx);
    });
  }
  reassign(stepId: string, userId: string, actor: Actor) { return this.prisma.$transaction((tx) => this.engine.reassign(stepId, userId, actor, tx)); }

  // ----- Helpers -----
  private async owned(id: string, actor: Actor, tx: Tx) {
    await this.repo.findVisible(id, actor.user, tx);
    const p = await this.repo.lock(id, tx);
    if (p.requesterId !== actor.user.id) throw fail.forbidden('Only the requester can change this PPL');
    if (!EDITABLE_STATUSES.includes(p.status)) throw fail.conflict('BAD_STATUS', 'This PPL can no longer be changed');
    return p;
  }
  private templateOf(id: string, tx: Tx) { return tx.pplTemplate.findUniqueOrThrow({ where: { id }, include: { fields: { orderBy: { sortOrder: 'asc' } }, pplType: true } }); }

  /** Validates the input against the template and calculates every formula and total. */
  private async content(b: Body, tpl: Template, user: AuthUser, pplId: string | null, tx: Tx, mode: 'draft' | 'submit' = 'draft') {
    const issues: Issue[] = [];
    const fields = toFields(tpl.fields);
    const by = { HEADER: fields.filter((f) => f.section === 'HEADER'), DETAIL: fields.filter((f) => f.section === 'DETAIL'), SCHEDULE: fields.filter((f) => f.section === 'SCHEDULE') };
    const sections = tpl.sections as TemplateSections;
    const vat = tpl.pplType.vatApplicable ? (await this.settings.get()).vatRate : 0;
    const strict = mode === 'submit';

    const city = await this.repo.areaOf(b.cityId, tx);
    if (!city?.picArea || (city.picArea.managerId !== user.id && city.picArea.supervisorId !== user.id)) issues.push({ path: 'cityId', message: 'You can only raise a PPL for a city in your area' });
    if (strict) for (const [k, label] of [['background', 'Latar belakang'], ['purpose', 'Tujuan'], ['periodStart', 'Periode mulai'], ['periodEnd', 'Periode selesai']] as const) if (!b[k]) issues.push({ path: k, message: `${label} is required` });
    if (b.previousPplId) {
      const old = b.previousPplId === pplId ? null : await tx.pplHeader.findFirst({ where: { AND: [{ id: b.previousPplId, pplTypeId: tpl.pplTypeId, status: 'APPROVED' }, this.repo.visible(user)] } });
      if (!old) issues.push({ path: 'previousPplId', message: 'Choose an approved PPL of the same type' });
    }
    const head = fieldsSchema(by.HEADER, mode).safeParse(b.headerData);
    if (!head.success) issues.push(...zodErrors(head.error).map((e) => ({ ...e, path: `headerData.${e.path}` })));

    const ids = (k: 'cityId' | 'outletId' | 'brandId') => [...new Set(b.lines.map((l) => l[k]).filter((x): x is string => !!x))];
    const [cities, outlets, brands] = await Promise.all([
      tx.city.findMany({ where: { id: { in: ids('cityId') } } }), tx.outlet.findMany({ where: { id: { in: ids('outletId') }, deletedAt: null } }), tx.brand.findMany({ where: { id: { in: ids('brandId') }, deletedAt: null } })]);
    const cityOf = new Map(cities.map((c) => [c.id, c])); const outletOf = new Map(outlets.map((o) => [o.id, o])); const brandOf = new Map(brands.map((x) => [x.id, x]));

    const lines = b.lines.map((l, i) => {
      const at = (p: string) => `lines.${i}.${p}`;
      const cfg = sections[l.section] as SectionConfig | null | undefined;
      if (!cfg) { issues.push({ path: at('section'), message: 'This form does not have that section' }); return null; }
      const show = (k: 'city' | 'outlet' | 'brand') => cfg[k] !== 'hidden';
      const line = { cityId: show('city') ? l.cityId ?? null : null, outletId: show('outlet') ? l.outletId ?? null : null, outletName: show('outlet') ? l.outletName : null, brandId: show('brand') ? l.brandId ?? null : null };
      if (line.cityId && cityOf.get(line.cityId)?.regionId !== city?.regionId) issues.push({ path: at('cityId'), message: 'The city must be in the same region as the PPL' });
      if (line.outletId) {
        const o = outletOf.get(line.outletId);
        if (!o) issues.push({ path: at('outletId'), message: 'Outlet not found' });
        else line.outletName = o.name;
      }
      if (line.brandId && !brandOf.has(line.brandId)) issues.push({ path: at('brandId'), message: 'Brand not found' });
      if (strict) {
        if (cfg.city === 'required' && !line.cityId) issues.push({ path: at('cityId'), message: 'Kota is required' });
        if (cfg.outlet === 'required' && !line.outletId && !line.outletName) issues.push({ path: at('outletName'), message: 'Outlet is required' });
        if (cfg.brand === 'required' && !line.brandId) issues.push({ path: at('brandId'), message: 'Brand is required' });
      }
      const r = fieldsSchema(by[l.section], mode).safeParse(l.data);
      if (!r.success) { issues.push(...zodErrors(r.error).map((e) => ({ ...e, path: at(`data.${e.path}`) }))); return null; }
      const data = computeRow(by[l.section], r.data, { VAT: vat });
      return { ...line, section: l.section, data, amount: l.section === 'DETAIL' ? rowAmount(fields, data) : 0 };
    });
    if (strict) for (const k of ['DETAIL', 'SCHEDULE'] as const) {
      const min = sections[k]?.minRows ?? 0;
      if (b.lines.filter((l) => l.section === k).length < min) issues.push({ path: 'lines', message: `${sections[k]!.title}: add at least ${min} line(s)` });
    }
    if (issues.length) throw new ValidationFailed(issues);

    const good = lines.filter((l) => l !== null);
    const headerData = computeRow(by.HEADER, head.data!, { VAT: vat });
    const details = good.filter((l) => l.section === 'DETAIL');
    const t = computeTotals(fields, headerData, details.map((l) => l.data), vat);
    if (strict && t.amount <= 0) throw new ValidationFailed([{ path: 'lines', message: 'The total cost must be more than zero' }]);
    if (t.total >= 1e15) throw new ValidationFailed([{ path: 'lines', message: 'The total cost is too large' }]);
    return {
      lines: good, fields, vat, headerAmount: roundTo(t.amount - details.reduce((s, l) => s + l.amount, 0), 2),
      header: {
        title: b.title, cityId: b.cityId, background: b.background, purpose: b.purpose, notes: b.notes, periodStart: date(b.periodStart), periodEnd: date(b.periodEnd),
        taxObjectId: b.taxObjectId ?? null, previousPplId: b.previousPplId ?? null, headerData: json(headerData), vatRate: vat, amount: t.amount, vatAmount: t.vat, totalAmount: t.total,
        targetSales: t.targetSales, avgSales: t.avgSales, costRatio: t.costRatio,
      },
    };
  }

  private async replaceLines(pplId: string, c: Awaited<ReturnType<PplService['content']>>, actor: Actor, tx: Tx) {
    const who = { createdBy: actor.user.id, updatedBy: actor.user.id };
    await tx.pplDetail.deleteMany({ where: { pplId } });
    const no = { DETAIL: 0, SCHEDULE: 0 };
    await tx.pplDetail.createMany({ data: c.lines.map((l) => ({ ...l, data: json(l.data), pplId, lineNo: ++no[l.section], ...who })) });

    const groups = new Map<string | null, { amount: number; target: number | null }>();
    const add = (b: string | null, amount: number, target: number | null) => {
      const g = groups.get(b) ?? { amount: 0, target: null };
      groups.set(b, { amount: g.amount + amount, target: target === null ? g.target : (g.target ?? 0) + target });
    };
    for (const l of c.lines) if (l.section === 'DETAIL') add(l.brandId, l.amount, rowSemantic(c.fields, l.data, 'TARGET_SALES'));
    if (c.headerAmount > 0) add(null, c.headerAmount, null);
    await tx.pplBudget.deleteMany({ where: { pplId } });
    // Round each part and put the rest on the last one, so the parts always add up to the header.
    const list = [...groups].map(([brandId, g]) => ({ brandId, planned: roundTo(g.amount, 2), target: g.target, vat: roundTo(g.amount * c.vat, 2) }));
    const last = list[list.length - 1];
    if (last) last.vat = roundTo(last.vat + c.header.vatAmount - list.reduce((s, x) => s + x.vat, 0), 2);
    await tx.pplBudget.createMany({ data: list.map((x) => ({ pplId, brandId: x.brandId, plannedAmount: x.planned, vatAmount: x.vat, totalAmount: roundTo(x.planned + x.vat, 2), targetSales: x.target, ...who })) });
  }

  private checkAttachments(p: FullPpl, tpl: Template): Issue[] {
    const current = p.attachments.filter((a) => a.isCurrent);
    const issues: Issue[] = [];
    for (const r of tpl.requiredAttachments as { category: AttachmentCategory; min: number }[]) {
      if (current.filter((a) => a.category === r.category).length < r.min) issues.push({ path: 'attachments', message: `${ATTACHMENT_CATEGORIES[r.category]}: at least ${r.min} file(s) required` });
    }
    for (const a of current) if (a.file.scanStatus !== 'CLEAN') issues.push({ path: 'attachments', message: `"${a.file.originalFilename}" has not passed the malware scan yet` });
    return issues;
  }
  private snapshot(p: FullPpl) {
    const { instances: _i, revisions: _r, template, ...rest } = p;
    return { ...rest, template: { id: template.id, version: template.version }, attachments: p.attachments.filter((a) => a.isCurrent).map((a) => ({ id: a.id, category: a.category, version: a.version, filename: a.file.originalFilename, sha256: a.file.sha256 })) };
  }
}

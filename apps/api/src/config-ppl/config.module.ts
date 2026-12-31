import { Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { approverMappingSchema, pplTypeSchema, templateSchema, validateFormulas, workflowSchema, type FormField, type TemplateInput, type WorkflowInput } from '@ppl/shared';
import { Actor, Can, CurrentActor, DocBody, fail, Id, ValidationFailed, ZBody } from '../common/http';
import { AuditService } from '../common/audit.service';
import { PrismaService, Tx } from '../common/prisma.service';
import { toFields } from '../ppl/ppl.service';

const json = (v: unknown) => v as Prisma.InputJsonValue;
const orderFields = { fields: { orderBy: { sortOrder: 'asc' as const } } };

@Injectable()
export class ConfigService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  // ----- PPL types -----
  types() { return this.prisma.pplType.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } }); }
  async saveType(id: string | null, b: z.output<typeof pplTypeSchema>, a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const old = id ? await tx.pplType.findUniqueOrThrow({ where: { id }, include: { _count: { select: { headers: true } } } }) : null;
      if (old?._count.headers && (old.code !== b.code || old.numberCode !== b.numberCode)) throw fail.conflict('IN_USE', 'The codes cannot change once PPLs of this type exist');
      const t = old ? await tx.pplType.update({ where: { id: old.id }, data: { ...b, updatedBy: a.user.id } })
        : await tx.pplType.create({ data: { ...b, sortOrder: 100, createdBy: a.user.id, sequence: { create: {} }, workflow: { create: { name: `Flow approval ${b.name}`, createdBy: a.user.id } } } });
      await this.audit.log(a, old ? 'TYPE_UPDATE' : 'TYPE_CREATE', 'ppl_types', t.id, b, tx);
      return t;
    });
  }
  // ----- Form templates -----
  templates(pplTypeId: string) { return this.prisma.pplTemplate.findMany({ where: { pplTypeId }, orderBy: { version: 'desc' }, include: orderFields }); }
  async published(pplTypeId: string) {
    const t = await this.prisma.pplTemplate.findFirst({ where: { pplTypeId, status: 'PUBLISHED' }, include: { ...orderFields, pplType: true } });
    if (!t) throw new NotFoundException({ code: 'NO_TEMPLATE', message: 'This PPL type has no published form' });
    return { ...t, fields: toFields(t.fields) };
  }
  private checkTemplate(b: TemplateInput) {
    const issues: { path: string; message: string }[] = [];
    for (const s of ['HEADER', 'DETAIL', 'SCHEDULE'] as const) {
      const fs = b.fields.filter((f) => f.section === s);
      if (s !== 'HEADER' && fs.length && !b.sections[s]) issues.push({ path: 'sections', message: `Section ${s} has fields but is switched off` });
      const dup = fs.find((f, i) => fs.findIndex((x) => x.key === f.key) !== i);
      if (dup) issues.push({ path: 'fields', message: `Field key "${dup.key}" is used twice in ${s}` });
      for (const m of validateFormulas(fs)) issues.push({ path: 'fields', message: m });
    }
    for (const f of b.fields) {
      if (f.type === 'SELECT' && !f.options?.length) issues.push({ path: 'fields', message: `${f.label}: add at least one option` });
      if (f.semantic !== 'NONE' && !['NUMBER', 'CURRENCY', 'FORMULA'].includes(f.type)) issues.push({ path: 'fields', message: `${f.label}: only a number can feed the budget` });
      if (f.section === 'SCHEDULE' && f.semantic !== 'NONE') issues.push({ path: 'fields', message: `${f.label}: schedule fields do not feed the budget` });
    }
    if (!(b.fields as FormField[]).some((f) => f.semantic === 'AMOUNT')) issues.push({ path: 'fields', message: 'Mark at least one field as the budget amount' });
    if (issues.length) throw new ValidationFailed(issues, 'The form is not valid');
  }
  /** Changes go to a draft version. The published version stays as it is until the draft is published. */
  async saveTemplate(pplTypeId: string, b: TemplateInput, a: Actor) {
    this.checkTemplate(b);
    return this.prisma.$transaction(async (tx) => {
      await this.lockType(pplTypeId, tx);
      const last = await tx.pplTemplate.findFirst({ where: { pplTypeId }, orderBy: { version: 'desc' } });
      if (last?.status === 'DRAFT') await tx.pplTemplate.delete({ where: { id: last.id } });
      const version = last ? (last.status === 'DRAFT' ? last.version : last.version + 1) : 1;
      const t = await tx.pplTemplate.create({ data: { pplTypeId, version, name: b.name, sections: json(b.sections), requiredAttachments: json(b.requiredAttachments), claimTerms: json(b.claimTerms), createdBy: a.user.id,
        fields: { create: b.fields.map(({ options, ...f }, i) => ({ ...f, options: f.type === 'SELECT' && options ? options : undefined, formula: f.type === 'FORMULA' ? f.formula : null, sortOrder: i, createdBy: a.user.id })) } }, include: orderFields });
      await this.audit.log(a, 'TEMPLATE_SAVE', 'ppl_templates', t.id, { version }, tx);
      return t;
    });
  }
  async publishTemplate(id: string, a: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const t = await tx.pplTemplate.findUniqueOrThrow({ where: { id } });
      await this.lockType(t.pplTypeId, tx);
      if ((await tx.pplTemplate.findUnique({ where: { id } }))?.status !== 'DRAFT') throw fail.conflict('NOT_DRAFT', 'Only a draft can be published');
      await tx.pplTemplate.updateMany({ where: { pplTypeId: t.pplTypeId, status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      await tx.pplTemplate.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date(), updatedBy: a.user.id } });
      await this.audit.log(a, 'TEMPLATE_PUBLISH', 'ppl_templates', id, { version: t.version }, tx);
    });
  }
  private lockType(id: string, tx: Tx) { return tx.$queryRaw`SELECT id FROM ppl_types WHERE id = ${id}::uuid FOR UPDATE`; }
  // ----- Workflows -----
  workflow(pplTypeId: string) { return this.prisma.pplWorkflow.findUniqueOrThrow({ where: { pplTypeId }, include: { versions: { orderBy: { version: 'desc' }, include: { steps: { orderBy: { sequence: 'asc' }, include: { role: true, user: { select: { id: true, fullName: true } } } } } } } }); }
  async saveWorkflow(pplTypeId: string, b: WorkflowInput, a: Actor) {
    const last = b.steps[b.steps.length - 1]!;
    if (last.minAmount != null || last.vacantPolicy === 'SKIP') throw new ValidationFailed([{ path: `steps.${b.steps.length - 1}`, message: 'The last step is the final approval: it must always apply and cannot be skipped' }]);
    return this.prisma.$transaction(async (tx) => {
      await this.lockType(pplTypeId, tx);
      const wf = await tx.pplWorkflow.findUniqueOrThrow({ where: { pplTypeId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
      const old = wf.versions[0];
      if (old?.status === 'DRAFT') await tx.pplWorkflowVersion.delete({ where: { id: old.id } });
      const version = old ? (old.status === 'DRAFT' ? old.version : old.version + 1) : 1;
      const v = await tx.pplWorkflowVersion.create({ data: { workflowId: wf.id, version, createdBy: a.user.id, steps: { create: b.steps.map((s, i) => ({ ...s, userId: s.approverSource === 'USER' ? s.userId : null, sequence: i + 1, createdBy: a.user.id })) } } });
      await this.audit.log(a, 'WORKFLOW_SAVE', 'ppl_workflow_versions', v.id, { version, steps: b.steps }, tx);
      return v;
    });
  }
  /** Requests that are already running keep the version they started with. */
  async publishWorkflow(id: string, a: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const v = await tx.pplWorkflowVersion.findUniqueOrThrow({ where: { id }, include: { workflow: true } });
      await this.lockType(v.workflow.pplTypeId, tx);
      if ((await tx.pplWorkflowVersion.findUnique({ where: { id } }))?.status !== 'DRAFT') throw fail.conflict('NOT_DRAFT', 'Only a draft can be published');
      await tx.pplWorkflowVersion.updateMany({ where: { workflowId: v.workflowId, status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      await tx.pplWorkflowVersion.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date(), updatedBy: a.user.id } });
      await this.audit.log(a, 'WORKFLOW_PUBLISH', 'ppl_workflow_versions', id, { version: v.version }, tx);
    });
  }
  // ----- Approver mappings -----
  mappings() { return this.prisma.pplApproverMapping.findMany({ orderBy: [{ role: { name: 'asc' } }, { createdAt: 'asc' }], include: { role: true, user: { select: { id: true, fullName: true, isActive: true } }, zone: true, region: true, city: true, pplType: { select: { id: true, name: true } } } }); }
  async saveMapping(id: string | null, b: z.output<typeof approverMappingSchema>, a: Actor) {
    if ([b.zoneId, b.regionId, b.cityId].filter(Boolean).length > 1) throw new ValidationFailed([{ path: 'zoneId', message: 'Choose one of zone, region or city' }]);
    return this.prisma.$transaction(async (tx) => {
      const scope = { roleId: b.roleId, zoneId: b.zoneId ?? null, regionId: b.regionId ?? null, cityId: b.cityId ?? null, pplTypeId: b.pplTypeId ?? null };
      await tx.$queryRaw`SELECT id FROM roles WHERE id = ${b.roleId}::uuid FOR UPDATE`;
      if (await tx.pplApproverMapping.findFirst({ where: { ...scope, ...(id ? { NOT: { id } } : {}) } })) throw fail.conflict('DUPLICATE', 'An approver is already set for this role and area');
      const data = { ...scope, userId: b.userId };
      const m = id ? await tx.pplApproverMapping.update({ where: { id }, data: { ...data, updatedBy: a.user.id } }) : await tx.pplApproverMapping.create({ data: { ...data, createdBy: a.user.id } });
      await this.audit.log(a, id ? 'MAPPING_UPDATE' : 'MAPPING_CREATE', 'ppl_approver_mappings', m.id, data, tx);
      return m;
    });
  }
  async deleteMapping(id: string, a: Actor) { await this.prisma.$transaction(async (tx) => { const m = await tx.pplApproverMapping.delete({ where: { id } }); await this.audit.log(a, 'MAPPING_DELETE', 'ppl_approver_mappings', id, m, tx); }); }
}

@ApiTags('PPL configuration') @ApiBearerAuth() @Controller()
export class ConfigController {
  constructor(private readonly s: ConfigService) {}
  @Get('ppl-types') types() { return this.s.types(); }
  @Post('ppl-types') @Can('template.manage') @DocBody(pplTypeSchema) addType(@ZBody(pplTypeSchema) b: z.output<typeof pplTypeSchema>, @CurrentActor() a: Actor) { return this.s.saveType(null, b, a); }
  @Put('ppl-types/:id') @Can('template.manage') @DocBody(pplTypeSchema) editType(@Id() id: string, @ZBody(pplTypeSchema) b: z.output<typeof pplTypeSchema>, @CurrentActor() a: Actor) { return this.s.saveType(id, b, a); }
  /** The form that a new PPL of this type uses. */
  @Get('ppl-types/:id/form') form(@Id() id: string) { return this.s.published(id); }
  @Get('ppl-types/:id/templates') @Can('template.manage') templates(@Id() id: string) { return this.s.templates(id); }
  @Put('ppl-types/:id/templates/draft') @Can('template.manage') @DocBody(templateSchema) saveTemplate(@Id() id: string, @ZBody(templateSchema) b: TemplateInput, @CurrentActor() a: Actor) { return this.s.saveTemplate(id, b, a); }
  @Post('templates/:id/publish') @Can('template.manage') @HttpCode(204) publishTemplate(@Id() id: string, @CurrentActor() a: Actor) { return this.s.publishTemplate(id, a); }
  @Get('ppl-types/:id/workflow') @Can('workflow.manage') workflow(@Id() id: string) { return this.s.workflow(id); }
  @Put('ppl-types/:id/workflow/draft') @Can('workflow.manage') @DocBody(workflowSchema) saveWorkflow(@Id() id: string, @ZBody(workflowSchema) b: WorkflowInput, @CurrentActor() a: Actor) { return this.s.saveWorkflow(id, b, a); }
  @Post('workflow-versions/:id/publish') @Can('workflow.manage') @HttpCode(204) publishWorkflow(@Id() id: string, @CurrentActor() a: Actor) { return this.s.publishWorkflow(id, a); }
  @Get('approver-mappings') @Can('workflow.manage') mappings() { return this.s.mappings(); }
  @Post('approver-mappings') @Can('workflow.manage') @DocBody(approverMappingSchema) addMapping(@ZBody(approverMappingSchema) b: z.output<typeof approverMappingSchema>, @CurrentActor() a: Actor) { return this.s.saveMapping(null, b, a); }
  @Put('approver-mappings/:id') @Can('workflow.manage') @DocBody(approverMappingSchema) editMapping(@Id() id: string, @ZBody(approverMappingSchema) b: z.output<typeof approverMappingSchema>, @CurrentActor() a: Actor) { return this.s.saveMapping(id, b, a); }
  @Delete('approver-mappings/:id') @Can('workflow.manage') @HttpCode(204) deleteMapping(@Id() id: string, @CurrentActor() a: Actor) { return this.s.deleteMapping(id, a); }
}
@Module({ controllers: [ConfigController], providers: [ConfigService] })
export class PplConfigModule {}

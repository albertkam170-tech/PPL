import { Injectable } from '@nestjs/common';
import type { Decision, PplHeader, PplWorkflowStep } from '@prisma/client';
import { fail, type Actor } from '../common/http';
import type { Tx } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PplRepository } from './ppl.repository';

interface Scoped { userId: string; pplTypeId: string | null; cityId: string | null; regionId: string | null; zoneId: string | null }
/** Picks the most specific mapping: city, then region, then zone; the PPL type breaks a tie. */
export function bestMapping<T extends Scoped>(rows: T[], at: { pplTypeId: string; cityId: string; regionId: string; zoneId: string }): T | null {
  const fits = (a: string | null, b: string) => a === null || a === b;
  const score = (m: T) => (m.cityId ? 8 : 0) + (m.regionId ? 4 : 0) + (m.zoneId ? 2 : 0) + (m.pplTypeId ? 1 : 0);
  return rows.filter((m) => fits(m.pplTypeId, at.pplTypeId) && fits(m.cityId, at.cityId) && fits(m.regionId, at.regionId) && fits(m.zoneId, at.zoneId)).sort((a, b) => score(b) - score(a))[0] ?? null;
}

@Injectable()
export class WorkflowEngine {
  constructor(private readonly repo: PplRepository, private readonly notifications: NotificationsService, private readonly audit: AuditService) {}

  private async approverFor(step: PplWorkflowStep, ppl: PplHeader, tx: Tx) {
    const city = (await this.repo.areaOf(ppl.cityId, tx))!;
    let id: string | null | undefined;
    if (step.approverSource === 'USER') id = step.userId;
    else if (step.approverSource === 'PIC_MANAGER') id = city.picArea?.managerId;
    else id = bestMapping(await tx.pplApproverMapping.findMany({ where: { roleId: step.roleId } }), { pplTypeId: ppl.pplTypeId, cityId: ppl.cityId, regionId: city.regionId, zoneId: city.region.zoneId })?.userId;
    // A disabled account counts as a vacant position.
    return id ? tx.user.findFirst({ where: { id, isActive: true, deletedAt: null } }) : null;
  }

  /** Creates the approval route. Approvers are fixed now; an administrator can reassign a step later. */
  async start(ppl: PplHeader, actor: Actor, tx: Tx) {
    const version = await this.repo.publishedWorkflow(ppl.pplTypeId, tx);
    if (!version?.steps.length) throw fail.conflict('NO_WORKFLOW', 'This PPL type has no published approval workflow');
    const steps = version.steps.filter((s) => s.minAmount === null || ppl.totalAmount.gte(s.minAmount));
    const last = steps[steps.length - 1];
    if (!last) throw fail.conflict('NO_WORKFLOW', 'No approval step applies to this PPL');
    const plan: { step: PplWorkflowStep; approverId: string | null; skip: string | null }[] = [];
    for (const step of steps) {
      const approver = await this.approverFor(step, ppl, tx);
      const optional = step !== last;
      if (approver?.id === ppl.requesterId) {
        if (!optional) throw fail.conflict('SELF_APPROVAL', `You are the final approver (${step.name}), so you cannot submit this PPL yourself`);
        plan.push({ step, approverId: null, skip: 'The requester holds this position' });
      } else if (!approver) {
        if (!optional || step.vacantPolicy === 'BLOCK') throw fail.conflict('NO_APPROVER', `No active approver is set for "${step.name}" in this area. Ask an administrator to assign one.`);
        plan.push({ step, approverId: null, skip: 'The position is vacant' });
      } else plan.push({ step, approverId: approver.id, skip: null });
    }
    const inst = await tx.pplWorkflowInstance.create({ data: {
      pplId: ppl.id, versionId: version.id, revisionNo: ppl.revisionNo, createdBy: actor.user.id,
      steps: { create: plan.map((p, i) => ({ stepId: p.step.id, sequence: i + 1, name: p.step.name, roleId: p.step.roleId, approverId: p.approverId, slaHours: p.step.slaHours, status: p.skip ? 'SKIPPED' as const : 'WAITING' as const, skipReason: p.skip, actedAt: p.skip ? new Date() : null })) },
    } });
    await this.activateNext(inst.id, ppl, tx);
  }
  private async activateNext(instanceId: string, ppl: PplHeader, tx: Tx) {
    const next = await tx.pplWorkflowInstanceStep.findFirst({ where: { instanceId, status: 'WAITING' }, orderBy: { sequence: 'asc' } });
    if (!next) return false;
    const now = new Date();
    await tx.pplWorkflowInstanceStep.update({ where: { id: next.id }, data: { status: 'PENDING', activatedAt: now, dueAt: new Date(now.getTime() + next.slaHours * 3_600_000) } });
    await this.notifications.notify([next.approverId!], { type: 'APPROVAL_REQUEST', pplId: ppl.id, title: `${ppl.pplNumber} needs your approval`, body: `${ppl.pplNumber} - ${ppl.title}\nStep: ${next.name}` }, tx);
    return true;
  }

  async decide(ppl: PplHeader, decision: Decision, comment: string | null, actor: Actor, tx: Tx) {
    const inst = await tx.pplWorkflowInstance.findFirst({ where: { pplId: ppl.id, status: 'RUNNING' }, include: { steps: { where: { status: 'PENDING' } } } });
    const step = inst?.steps[0];
    if (ppl.status !== 'IN_APPROVAL' || !inst || !step) throw fail.conflict('NOT_PENDING', 'This PPL is not waiting for approval');
    if (step.approverId !== actor.user.id) throw fail.forbidden('This step is assigned to another approver');
    const now = new Date();
    await tx.pplApproval.create({ data: { pplId: ppl.id, instanceStepId: step.id, approverId: actor.user.id, revisionNo: ppl.revisionNo, decision, comment, ip: actor.ip } });
    await tx.pplWorkflowInstanceStep.update({ where: { id: step.id }, data: { status: decision, actedAt: now } });
    await this.audit.log(actor, `PPL_${decision}`, 'ppl_headers', ppl.id, { step: step.name, revisionNo: ppl.revisionNo, comment }, tx);
    if (decision === 'APPROVED' && (await this.activateNext(inst.id, ppl, tx))) return;

    await this.close(inst.id, decision, tx);
    const status = decision === 'REVISION' ? 'REVISION_REQUIRED' as const : decision;
    await tx.pplHeader.update({ where: { id: ppl.id }, data: { status, completedAt: decision === 'REVISION' ? null : now, lockVersion: { increment: 1 }, updatedBy: actor.user.id } });
    if (decision !== 'REVISION') await tx.pplAttachment.updateMany({ where: { pplId: ppl.id, lockedAt: null }, data: { lockedAt: now } });
    if (decision === 'APPROVED') await tx.$executeRaw`UPDATE ppl_budgets SET approved_amount = total_amount, updated_at = now(), updated_by = ${actor.user.id}::uuid WHERE ppl_id = ${ppl.id}::uuid`;
    const word = { APPROVED: 'is approved', REJECTED: 'was rejected', REVISION: 'needs a revision' }[decision];
    await this.notifications.notify([ppl.requesterId], { type: `PPL_${decision}`, pplId: ppl.id, title: `${ppl.pplNumber} ${word}`, body: `${ppl.pplNumber} - ${ppl.title}\nBy: ${actor.user.fullName} (${step.name})${comment ? `\nNote: ${comment}` : ''}` }, tx);
  }
  async cancel(pplId: string, tx: Tx) {
    const inst = await tx.pplWorkflowInstance.findFirst({ where: { pplId, status: 'RUNNING' } });
    if (inst) await this.close(inst.id, 'CANCELLED', tx);
  }
  private async close(id: string, status: Decision | 'CANCELLED', tx: Tx) {
    await tx.pplWorkflowInstance.update({ where: { id }, data: { status, completedAt: new Date() } });
    await tx.pplWorkflowInstanceStep.updateMany({ where: { instanceId: id, status: { in: ['WAITING', 'PENDING'] } }, data: { status: 'CANCELLED' } });
  }
  async reassign(stepId: string, userId: string, actor: Actor, tx: Tx) {
    const st = await tx.pplWorkflowInstanceStep.findUniqueOrThrow({ where: { id: stepId }, include: { instance: true } });
    const ppl = await this.repo.lock(st.instance.pplId, tx);
    const cur = await tx.pplWorkflowInstanceStep.findUniqueOrThrow({ where: { id: stepId } });
    if (cur.status !== 'PENDING' && cur.status !== 'WAITING') throw fail.conflict('NOT_PENDING', 'This step is already finished');
    const to = await tx.user.findFirst({ where: { id: userId, isActive: true, deletedAt: null, roles: { some: { role: { permissions: { some: { permission: { code: 'ppl.approve' } } } } } } } });
    if (!to || to.id === ppl.requesterId) throw fail.bad('BAD_APPROVER', 'Choose an active user who may approve and who is not the requester');
    await tx.pplWorkflowInstanceStep.update({ where: { id: stepId }, data: { approverId: userId, lastReminderAt: null } });
    await this.audit.log(actor, 'STEP_REASSIGN', 'ppl_headers', ppl.id, { step: cur.name, from: cur.approverId, to: userId }, tx);
    if (cur.status === 'PENDING') await this.notifications.notify([userId], { type: 'APPROVAL_REQUEST', pplId: ppl.id, title: `${ppl.pplNumber} needs your approval`, body: `${ppl.pplNumber} - ${ppl.title}\nStep: ${cur.name}` }, tx);
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import nodemailer from 'nodemailer';
import { env } from '../common/env';
import { PrismaService, Repository, Tx } from '../common/prisma.service';
import { SettingsService } from '../common/settings.service';

export interface Mail { to: string; subject: string; text: string; html: string }
type Sender = (m: Mail) => Promise<void>;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function createSender(log: Logger): Sender {
  if (env.MAIL_PROVIDER === 'ses') {
    const ses = new SESv2Client({ region: env.AWS_REGION });
    return async (m) => { await ses.send(new SendEmailCommand({ FromEmailAddress: env.MAIL_FROM, Destination: { ToAddresses: [m.to] }, Content: { Simple: { Subject: { Data: m.subject }, Body: { Text: { Data: m.text }, Html: { Data: m.html } } } } })); };
  }
  if (env.MAIL_PROVIDER === 'smtp') {
    // Microsoft 365: smtp.office365.com, port 587, STARTTLS.
    const t = nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465, requireTLS: true, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined });
    return async (m) => { await t.sendMail({ from: env.MAIL_FROM, ...m }); };
  }
  return async (m) => log.log(`[mail not sent] ${m.to}: ${m.subject}`);
}

@Injectable()
export class NotificationsService extends Repository {
  private readonly log = new Logger(NotificationsService.name);
  private readonly send = createSender(this.log);
  constructor(p: PrismaService, private readonly settings: SettingsService) { super(p); }

  /** Written in the business transaction; e-mail is sent afterwards by a job. */
  async notify(userIds: string[], n: { type: string; pplId?: string; title: string; body: string }, tx?: Tx) {
    const users = await this.db(tx).user.findMany({ where: { id: { in: [...new Set(userIds)] }, deletedAt: null }, select: { id: true, email: true } });
    const { emailEnabled } = await this.settings.get();
    await this.db(tx).pplNotification.createMany({ data: users.map((u) => ({ ...n, title: n.title.slice(0, 200), userId: u.id, emailStatus: emailEnabled && u.email ? 'PENDING' as const : 'NONE' as const })) });
  }
  async list(userId: string, q: { page: number; pageSize: number }) {
    const where = { userId };
    const [items, total, unread] = await Promise.all([
      this.prisma.pplNotification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: { id: true, pplId: true, type: true, title: true, body: true, readAt: true, createdAt: true } }),
      this.prisma.pplNotification.count({ where }), this.prisma.pplNotification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, total, unread, ...q };
  }
  async markRead(userId: string, id?: string) { await this.prisma.pplNotification.updateMany({ where: { userId, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } }); }

  async sendPending() {
    const rows = await this.prisma.pplNotification.findMany({ where: { emailStatus: 'PENDING', emailAttempts: { lt: 5 } }, include: { user: true }, orderBy: { createdAt: 'asc' }, take: 50 });
    for (const n of rows) {
      const link = n.pplId ? `${env.APP_URL}/ppl/${n.pplId}` : env.APP_URL;
      try {
        if (!n.user.email) throw new Error('The user has no e-mail address');
        await this.send({ to: n.user.email, subject: n.title.replace(/[\r\n]+/g, ' '), text: `${n.body}\n\n${link}`, html: `<p>${esc(n.body).replace(/\n/g, '<br>')}</p><p><a href="${esc(link)}">Open in PPL Management</a></p>` });
        await this.prisma.pplNotification.update({ where: { id: n.id }, data: { emailStatus: 'SENT', emailSentAt: new Date(), emailAttempts: { increment: 1 }, emailError: null } });
      } catch (e) {
        const attempts = n.emailAttempts + 1;
        await this.prisma.pplNotification.update({ where: { id: n.id }, data: { emailAttempts: attempts, emailStatus: attempts >= 5 ? 'FAILED' : 'PENDING', emailError: String((e as Error).message).slice(0, 500) } });
      }
    }
  }
  /** Reminds approvers of steps that have waited longer than the configured interval. */
  async remindApprovers(now = new Date()) {
    const s = await this.settings.get();
    if (!s.reminderEnabled) return 0;
    const before = new Date(now.getTime() - s.reminderIntervalHours * 3_600_000);
    const steps = await this.prisma.pplWorkflowInstanceStep.findMany({
      where: { status: 'PENDING', approverId: { not: null }, activatedAt: { lt: before }, OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: before } }] },
      include: { instance: { include: { ppl: true } } }, take: 200,
    });
    for (const st of steps) {
      const { ppl } = st.instance;
      const late = !!st.dueAt && st.dueAt < now;
      await this.prisma.$transaction(async (tx) => {
        await tx.pplWorkflowInstanceStep.update({ where: { id: st.id }, data: { lastReminderAt: now } });
        await this.notify([st.approverId!], { type: 'REMINDER', pplId: ppl.id, title: `${late ? 'Overdue' : 'Reminder'}: ${ppl.pplNumber} waits for your approval`, body: `${ppl.pplNumber} - ${ppl.title}\nStep: ${st.name}` }, tx);
      });
    }
    return steps.length;
  }
}

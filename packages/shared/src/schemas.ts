import { z } from 'zod';
import { ATTACHMENT_CATEGORY_CODES, FILE_TYPES, PERMISSION_CODES, PPL_STATUSES, extensionOf } from './constants';
import { FIELD_SECTIONS, FIELD_SEMANTICS, FIELD_TYPES, isoDate } from './form';

const id = z.uuid();
const text = (max: number) => z.string().trim().min(1, 'Required').max(max);
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const optId = z.preprocess((v) => (v === '' ? null : v), id.nullish());
const data = z.record(z.string().max(64), z.unknown());

export const passwordSchema = z.string().min(12, 'Use at least 12 characters').max(72, 'Use at most 72 characters')
  .refine((v) => new TextEncoder().encode(v).length <= 72, 'Use at most 72 bytes')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Include upper case, lower case and a digit');

export const loginSchema = z.object({ username: text(150), password: z.string().min(1, 'Required').max(200) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, 'Required').max(200), newPassword: passwordSchema });

export const userSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,60}$/, 'Use 3-60 letters, digits, dots, dashes'),
  fullName: text(150),
  email: z.preprocess((v) => (v === '' ? null : v), z.email().toLowerCase().nullish()),
  isActive: z.boolean().default(true),
  roleIds: z.array(id).max(20),
});
export const setPasswordSchema = z.object({ password: passwordSchema });
export const rolePermissionsSchema = z.object({ permissions: z.array(z.enum(PERMISSION_CODES as [string, ...string[]])) });

export const pplLineSchema = z.object({
  section: z.enum(['DETAIL', 'SCHEDULE']).default('DETAIL'),
  cityId: optId, outletId: optId, brandId: optId,
  outletName: optText(200),
  data: data.default({}),
});
const pplBody = z.object({
  title: text(200),
  cityId: id,
  background: optText(5000), purpose: optText(5000), notes: optText(5000),
  periodStart: z.preprocess((v) => (v === '' ? null : v), isoDate.nullish()),
  periodEnd: z.preprocess((v) => (v === '' ? null : v), isoDate.nullish()),
  taxObjectId: optId,
  previousPplId: optId,
  headerData: data.default({}),
  lines: z.array(pplLineSchema).max(300).default([]),
});
const periodOk = (v: { periodStart?: string | null; periodEnd?: string | null }) => !v.periodStart || !v.periodEnd || v.periodStart <= v.periodEnd;
const periodMsg = { message: 'The end date is before the start date', path: ['periodEnd'] };
export const pplCreateSchema = pplBody.extend({ pplTypeId: id }).refine(periodOk, periodMsg);
export const pplUpdateSchema = pplBody.extend({ lockVersion: z.number().int() }).refine(periodOk, periodMsg);
export type PplCreateInput = z.output<typeof pplCreateSchema>;
export type PplUpdateInput = z.output<typeof pplUpdateSchema>;

export const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'REVISION']),
  comment: optText(2000),
}).refine((v) => v.decision === 'APPROVED' || !!v.comment, { message: 'A reason is required', path: ['comment'] });
export const cancelSchema = z.object({ reason: text(2000) });
export const realisationSchema = z.object({
  hoRemarks: optText(5000),
  budgets: z.array(z.object({ id, actualAmount: z.number().min(0).max(1e15).nullable() })).max(300),
});

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
});
export const pplFilterSchema = z.object({
  search: z.string().trim().max(200).optional(),
  status: z.enum(PPL_STATUSES).optional(),
  pplTypeId: id.optional(), regionId: id.optional(), zoneId: id.optional(), cityId: id.optional(), brandId: id.optional(),
  mine: z.enum(['true', 'false']).optional(),
  from: isoDate.optional(), to: isoDate.optional(),
});
export const pplQuerySchema = pageSchema.extend(pplFilterSchema.shape).extend({
  sort: z.enum(['createdAt', 'pplNumber', 'totalAmount', 'status', 'submittedAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const uploadRequestSchema = z.object({
  pplId: id,
  category: z.enum(ATTACHMENT_CATEGORY_CODES),
  filename: text(255).refine((n) => !/[\/\\\x00-\x1f]/.test(n), 'Invalid file name'),
  mimeType: text(150),
  size: z.number().int().min(1, 'The file is empty'),
  sha256: z.string().regex(/^[a-f0-9]{64}$/, 'Must be a hex SHA-256'),
  /** Set to upload a new version of an existing attachment. */
  replacesAttachmentId: optId,
}).refine((v) => FILE_TYPES[extensionOf(v.filename)]?.includes(v.mimeType), { message: 'This file type is not allowed', path: ['filename'] });
export type UploadRequest = z.output<typeof uploadRequestSchema>;
export const uploadConfirmSchema = z.object({
  parts: z.array(z.object({ partNumber: z.number().int().min(1).max(10000), etag: text(200) })).max(10000).optional(),
});

const column = z.enum(['required', 'optional', 'hidden']);
const section = z.object({ title: text(100), city: column, outlet: column, brand: column, minRows: z.number().int().min(0).max(100) });
export const templateFieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-zA-Z0-9_]{0,40}$/, 'Start with a lower-case letter; letters, digits and _ only'),
  label: text(150),
  section: z.enum(FIELD_SECTIONS),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(text(150)).max(100).nullish(),
  formula: optText(500),
  format: z.enum(['NUMBER', 'CURRENCY', 'PERCENT']).nullish(),
  semantic: z.enum(FIELD_SEMANTICS).default('NONE'),
  helpText: optText(500),
  min: z.number().nullish(), max: z.number().nullish(),
});
export const templateSchema = z.object({
  name: text(150),
  sections: z.object({ DETAIL: section.nullish(), SCHEDULE: section.nullish() }),
  requiredAttachments: z.array(z.object({ category: z.enum(ATTACHMENT_CATEGORY_CODES), min: z.number().int().min(1).max(20) })).max(10).default([]),
  claimTerms: z.array(text(1000)).max(30).default([]),
  fields: z.array(templateFieldSchema).max(150),
});
export type TemplateInput = z.output<typeof templateSchema>;

export const workflowStepSchema = z.object({
  name: text(100),
  roleId: id,
  approverSource: z.enum(['PIC_MANAGER', 'MAPPING', 'USER']),
  userId: optId,
  vacantPolicy: z.enum(['SKIP', 'BLOCK']),
  minAmount: z.number().min(0).max(1e15).nullish(),
  slaHours: z.number().int().min(1).max(2160).default(48),
}).refine((s) => s.approverSource !== 'USER' || !!s.userId, { message: 'Choose the approver', path: ['userId'] });
export const workflowSchema = z.object({ steps: z.array(workflowStepSchema).min(1).max(15) });
export type WorkflowInput = z.output<typeof workflowSchema>;

export const approverMappingSchema = z.object({ roleId: id, userId: id, zoneId: optId, regionId: optId, cityId: optId, pplTypeId: optId });

export const pplTypeSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,30}$/),
  numberCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,12}$/),
  name: text(100), description: optText(1000),
  vatApplicable: z.boolean().default(false), isActive: z.boolean().default(true),
});
export const citySchema = z.object({ name: text(100).transform((v) => v.toUpperCase()), regionId: id });
export const regionSchema = z.object({ name: text(100).transform((v) => v.toUpperCase()), zoneId: id });
export const picAreaSchema = z.object({ managerId: optId, supervisorId: optId });
export const brandSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,30}$/), name: text(100), isActive: z.boolean().default(true) });
export const outletSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(50), name: text(200), cityId: id,
  channel: z.enum(['MT', 'GT']).nullish(), address: optText(1000), picName: optText(150), picPhone: optText(50),
  taxEntity: z.enum(['BADAN', 'ORANG_PRIBADI']).nullish(), isPkp: z.boolean().nullish(), isActive: z.boolean().default(true),
});
export const settingsSchema = z.object({
  vatRate: z.number().min(0).max(1),
  maxFileSizeMb: z.number().int().min(1).max(500),
  reminderEnabled: z.boolean(),
  reminderIntervalHours: z.number().int().min(1).max(720),
  emailEnabled: z.boolean(),
});
export type Settings = z.output<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = { vatRate: 0.11, maxFileSizeMb: 25, reminderEnabled: true, reminderIntervalHours: 24, emailEnabled: true };
export const auditQuerySchema = pageSchema.extend({ entity: z.string().max(50).optional(), entityId: z.string().max(50).optional(), action: z.string().max(60).optional(), from: isoDate.optional(), to: isoDate.optional() });

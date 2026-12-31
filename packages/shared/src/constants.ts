export const PERMISSIONS = {
  'ppl.create': 'Create and submit PPL requests',
  'ppl.read.all': 'View every PPL regardless of area',
  'ppl.approve': 'Decide on PPL steps assigned to the user',
  'ppl.export': 'Export PPL data to Excel',
  'ppl.realisation': 'Record realised cost, HO remarks and claim documents after approval',
  'report.view': 'View dashboard and reports',
  'master.manage': 'Manage cities, PIC areas, outlets, brands and tax objects',
  'template.manage': 'Manage PPL types and form templates',
  'workflow.manage': 'Manage approval workflows and approver mappings',
  'user.manage': 'Manage users and role assignments',
  'role.manage': 'Manage role permissions',
  'audit.view': 'View audit logs',
  'setting.manage': 'Manage system settings',
} as const;
export type PermissionCode = keyof typeof PERMISSIONS;
export const PERMISSION_CODES = Object.keys(PERMISSIONS) as PermissionCode[];

/** Extension -> accepted MIME types. The first MIME type is canonical. */
export const FILE_TYPES: Record<string, readonly string[]> = {
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
  pdf: ['application/pdf'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  xls: ['application/vnd.ms-excel'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  doc: ['application/msword'],
};
export const extensionOf = (name: string) => {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

export const ATTACHMENT_CATEGORIES = {
  'outlet-photo': 'Foto outlet / lokasi',
  proposal: 'Proposal',
  quotation: 'Penawaran vendor',
  skp: 'SKP (Surat Kerjasama)',
  'supporting-document': 'Dokumen pendukung',
  invoice: 'Kuitansi / invoice asli',
  'tax-invoice': 'Faktur pajak',
  'claim-evidence': 'Bukti klaim (foto pajangan, rekap sell in)',
  'approval-document': 'Dokumen approval',
} as const;
export type AttachmentCategory = keyof typeof ATTACHMENT_CATEGORIES;
export const ATTACHMENT_CATEGORY_CODES = Object.keys(ATTACHMENT_CATEGORIES) as [AttachmentCategory, ...AttachmentCategory[]];
/** Categories that may be added after approval, during the claim stage. */
export const CLAIM_CATEGORIES: AttachmentCategory[] = ['invoice', 'tax-invoice', 'claim-evidence'];

export const PPL_STATUSES = ['DRAFT', 'IN_APPROVAL', 'REVISION_REQUIRED', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type PplStatusCode = (typeof PPL_STATUSES)[number];
/** Statuses in which the requester may change the request. */
export const EDITABLE_STATUSES: PplStatusCode[] = ['DRAFT', 'REVISION_REQUIRED'];

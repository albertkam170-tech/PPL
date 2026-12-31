import type { AttachmentCategory, FormField, PplStatusCode, TemplateSections } from '@ppl/shared';
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
export interface Named { id: string; name: string }
export interface Person { id: string; fullName: string }
export interface PplType { id: string; code: string; numberCode: string; name: string; description: string | null; vatApplicable: boolean; isActive: boolean }
export interface PplRow {
  id: string; pplNumber: string; title: string; status: PplStatusCode; revisionNo: number; totalAmount: string; createdAt: string; submittedAt: string | null;
  pplType: { code: string; name: string }; city: { name: string; region: { name: string; zone: { name: string } } }; requester: Person;
  instances: { steps: { name: string; dueAt: string | null; approver: Person | null }[] }[];
}
export type StepStatus = 'WAITING' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVISION' | 'SKIPPED' | 'CANCELLED';
export interface Step { id: string; sequence: number; name: string; status: StepStatus; skipReason: string | null; dueAt: string | null; actedAt: string | null; approver: Person | null; approvals: { id: string; decision: string; comment: string | null; createdAt: string; approver: Person }[] }
export interface Attachment { id: string; category: AttachmentCategory; groupId: string; version: number; isCurrent: boolean; lockedAt: string | null; file: { originalFilename: string; sizeBytes: number; mimeType: string; sha256: string; scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'ERROR'; uploadedAt: string | null; uploader: Person } }
export interface Line { id: string; section: 'DETAIL' | 'SCHEDULE'; lineNo: number; cityId: string | null; outletId: string | null; outletName: string | null; brandId: string | null; amount: string; data: Record<string, unknown>; city: Named | null; outlet: { code: string; name: string } | null; brand: Named | null }
export interface FullPpl {
  id: string; pplNumber: string; pplTypeId: string; status: PplStatusCode; revisionNo: number; title: string; cityId: string; background: string | null; purpose: string | null; notes: string | null;
  periodStart: string | null; periodEnd: string | null; taxObjectId: string | null; previousPplId: string | null; headerData: Record<string, unknown>; vatRate: string; amount: string; vatAmount: string; totalAmount: string;
  targetSales: string | null; avgSales: string | null; costRatio: string | null; hoRemarks: string | null; cancelReason: string | null; submittedAt: string | null; completedAt: string | null; createdAt: string; lockVersion: number;
  pplType: PplType; template: Template; city: Named & { region: Named & { zone: Named } }; requester: Person; taxObject: TaxObject | null; previousPpl: { id: string; pplNumber: string } | null;
  details: Line[]; budgets: { id: string; brand: Named | null; plannedAmount: string; totalAmount: string; approvedAmount: string | null; actualAmount: string | null }[];
  instances: { id: string; revisionNo: number; status: string; steps: Step[] }[]; attachments: Attachment[]; revisions: { revisionNo: number; submittedAt: string; user: Person }[];
  can: { edit: boolean; submit: boolean; delete: boolean; cancel: boolean; decide: boolean; realise: boolean; reassign: boolean; attachCategories: AttachmentCategory[] };
}
export interface Template { id: string; version: number; name: string; status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; sections: TemplateSections; requiredAttachments: { category: AttachmentCategory; min: number }[]; claimTerms: string[]; fields: FormField[]; publishedAt: string | null; pplType?: PplType }
export interface TaxObject { id: string; category: string; name: string; ppn: string | null; badanPph23: string | null; badanPph42: string | null; opPph17: string | null; opPph42: string | null }
export interface Brand extends Named { code: string; isActive: boolean }
export interface City extends Named { regionId: string; picArea: { manager: Person | null; supervisor: Person | null } | null }
export interface Zone extends Named { regions: (Named & { zoneId: string; cities: City[] })[] }
export interface Outlet extends Named { code: string; cityId: string; city: Named; channel: 'MT' | 'GT' | null; address: string | null; picName: string | null; picPhone: string | null; taxEntity: 'BADAN' | 'ORANG_PRIBADI' | null; isPkp: boolean | null; isActive: boolean }
export interface Role extends Named { code: string; permissions: string[]; users: number }
export interface UserOption extends Person { roles: string[] }

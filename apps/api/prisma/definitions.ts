/**
 * Business definitions taken from "UPDATE OKTOBER 2026 - Form PPL PT Ore International
 * Distribution - INC FLOW APPROVAL": forms, calculations, claim terms, approval flows and tax rates.
 * They are only the starting point: administrators change them in the application.
 */
import type { FormField, FieldSection, FieldType, PermissionCode, SectionConfig, TemplateSections } from '@ppl/shared';
import { PERMISSION_CODES } from '@ppl/shared';

export const ROLES: { code: string; name: string; permissions: PermissionCode[] }[] = [
  { code: 'ADMIN', name: 'System Administrator', permissions: PERMISSION_CODES.filter((p) => p !== 'ppl.approve' && p !== 'ppl.create') },
  { code: 'ASS', name: 'Area Sales Supervisor (ASS / SPV)', permissions: ['ppl.create', 'ppl.export', 'report.view'] },
  { code: 'ASM', name: 'Area Sales Manager', permissions: ['ppl.create', 'ppl.approve', 'ppl.export', 'report.view'] },
  { code: 'RSM', name: 'Regional Sales Manager', permissions: ['ppl.approve', 'ppl.export', 'report.view'] },
  { code: 'BRAND_ACTIVATION', name: 'Brand Activation', permissions: ['ppl.approve', 'ppl.export', 'report.view'] },
  { code: 'SENIOR_TRADE_MARKETING', name: 'Senior Trade Marketing', permissions: ['ppl.approve', 'ppl.export', 'report.view'] },
  { code: 'MD_MANAGER', name: 'Merchandiser Manager', permissions: ['ppl.approve', 'ppl.export', 'report.view'] },
  { code: 'RTM', name: 'RTM (Route to Market)', permissions: ['ppl.approve', 'ppl.read.all', 'ppl.export', 'report.view'] },
  { code: 'HOS', name: 'Head of Sales', permissions: ['ppl.approve', 'ppl.read.all', 'ppl.export', 'report.view'] },
  { code: 'PPL_ADMIN', name: 'PPL Admin (Head Office)', permissions: ['ppl.read.all', 'ppl.export', 'ppl.realisation', 'report.view', 'master.manage'] },
  { code: 'VIEWER', name: 'Management (read only)', permissions: ['ppl.read.all', 'ppl.export', 'report.view'] },
];

export const BRANDS = [
  ['FACETOLOGY', 'Facetology'], ['SCORA', 'Scora'], ['DEOXIDE', 'Deoxide'],
  ['HAIR_INC', 'Hair Inc'], ['GLAMERA', 'Glamera'], ['MIXED', 'Mixed / All Brand'],
] as const;

type Tax = { category: string; name: string; ppn?: number; badanPph23?: number; badanPph42?: number; opPph17?: string; opPph42?: number };
const OP = '5% x 50% x Bruto';
const std = (category: string, name: string): Tax => ({ category, name, ppn: 0.11, badanPph23: 0.02, opPph17: OP });
export const TAX_OBJECTS: Tax[] = [
  { category: 'Rental Space', name: 'Floor Display', ppn: 0.11, badanPph42: 0.1, opPph42: 0.1 },
  { category: 'Rental Space', name: 'Backwall', ppn: 0.11, badanPph42: 0.1, opPph42: 0.1 },
  { category: 'Rental Space', name: 'End Gondola', ppn: 0.11, badanPph23: 0.02, opPph17: '2%' },
  { category: 'Rental Space', name: 'COC', ppn: 0.11, badanPph23: 0.02, opPph17: '2%' },
  { category: 'Rental Space', name: 'Sewa Shelving (reguler)', ppn: 0.11, badanPph23: 0.02, opPph17: '2%' },
  std('Partisipasi', 'Kerjasama Partisipasi'), std('Partisipasi', 'Grand Opening'), std('Partisipasi', 'Mailer'),
  std('Listing Fee', 'Listing Fee (NOO / NOP)'),
  std('Jasa Manajemen', 'Klaim logistik'), std('Jasa Manajemen', 'Distribution Fee'),
  std('Jasa Manajemen', 'Management Fee / Sales Exclusive'), std('Jasa Manajemen', 'Surat Kerjasama Event'),
  { category: 'Program Penjualan Tertentu', name: 'Consumer Promo' },
  { category: 'Program Penjualan Tertentu', name: 'Service Level Penalty' },
  { category: 'Program Penjualan Tertentu', name: 'Rafaksi' },
  { category: 'Kerjasama', name: 'Rebate', badanPph23: 0.15, opPph17: '15%' },
];

const make = (section: FieldSection) => (key: string, label: string, type: FieldType, x: Partial<FormField> = {}): FormField =>
  ({ key, label, section, type, required: false, semantic: 'NONE', ...x });
const h = make('HEADER');
const d = make('DETAIL');
const s = make('SCHEDULE');
const REQ = { required: true };
const calc = (formula: string, format: FormField['format'], x: Partial<FormField> = {}) => ({ formula, format, ...x });

const history = [
  d('sales1', 'History sales bulan ke-1', 'CURRENCY', { helpText: 'Bulan terlama dari 3 bulan terakhir' }),
  d('sales2', 'History sales bulan ke-2', 'CURRENCY'),
  d('sales3', 'History sales bulan ke-3', 'CURRENCY', { helpText: 'Bulan terakhir' }),
  d('avgSales', 'AVG sales', 'FORMULA', calc('AVG(sales1,sales2,sales3)', 'CURRENCY', { semantic: 'AVG_SALES' })),
];
const channel = d('channel', 'MT / GT', 'SELECT', { options: ['MT', 'GT'], required: true });
const remarks = d('remarks', 'Remarks', 'TEXTAREA');

const listing = (extra: FormField[]) => [
  h('distributorName', 'Nama distributor', 'TEXT'),
  d('storeCount', 'Jumlah store', 'NUMBER', { required: true, min: 1 }), channel,
  d('products', 'Description produk', 'TEXTAREA', REQ),
  d('skuCount', 'Jumlah produk listing', 'NUMBER', { required: true, min: 1 }),
  d('listingFee', 'Listing fee / produk', 'CURRENCY', REQ),
  d('totalExcl', 'Total listing fee (exclude VAT)', 'FORMULA', calc('listingFee*skuCount', 'CURRENCY', { semantic: 'AMOUNT' })),
  d('totalIncl', 'Total listing fee (include VAT)', 'FORMULA', calc('totalExcl*(1+VAT)', 'CURRENCY')),
  d('firstPo', 'Estimasi first PO', 'CURRENCY', REQ),
  ...extra, remarks,
];
const rental = [
  ...history,
  d('costPerMonth', 'Biaya / month', 'CURRENCY', { required: true, semantic: 'MONTHLY_COST' }),
  d('months', 'Jumlah bulan', 'NUMBER', { required: true, min: 1, max: 60 }),
  d('totalExcl', 'Total biaya (exclude VAT)', 'FORMULA', calc('costPerMonth*months', 'CURRENCY', { semantic: 'AMOUNT' })),
  d('totalIncl', 'Total biaya (include VAT)', 'FORMULA', calc('totalExcl*(1+VAT)', 'CURRENCY')),
  d('targetSales', 'Target sales / bulan', 'CURRENCY', { required: true, semantic: 'TARGET_SALES' }),
  d('crAvg', 'C/R biaya vs AVG sales', 'FORMULA', calc('costPerMonth/avgSales', 'PERCENT')),
  d('crTarget', 'C/R biaya vs target sales', 'FORMULA', calc('costPerMonth/targetSales', 'PERCENT')),
  d('sizeMaterial', 'Ukuran & bahan', 'TEXTAREA'),
  d('need', 'Kebutuhan', 'SELECT', { options: ['Desain', 'Produksi', 'Desain & Produksi'] }),
  d('vendors', 'Rekomendasi vendor (min. 2)', 'TEXTAREA'),
  d('picAddress', 'Nomor PIC & alamat toko', 'TEXTAREA'),
  d('photoUrl', 'Link foto', 'URL'),
  remarks,
];
const rentalPlan = [
  s('period', 'Periode', 'MONTH', REQ),
  s('rentType', 'Rent', 'TEXT', { helpText: 'Contoh: BACKWALL, NEON BOX' }),
  s('baStatus', 'BA / Non BA', 'SELECT', { options: ['BA', 'NON BA'] }),
  s('target', 'Target / bulan', 'CURRENCY', { required: true, helpText: 'Target per rent, bukan target per toko' }),
  s('cost', 'Biaya / bulan', 'CURRENCY', REQ),
  s('stm', 'STM', 'CURRENCY', { helpText: 'Kosongkan untuk pengajuan baru; isi histori penjualan untuk perpanjangan' }),
  s('costRatio', 'Cost ratio', 'FORMULA', calc('cost/stm', 'PERCENT')),
  s('status', 'Status', 'SELECT', { options: ['BARU', 'RENEWAL'], required: true }),
  s('notes', 'Notes', 'TEXTAREA'),
];
const promo = [
  d('storeCount', 'Jumlah store', 'NUMBER', { required: true, min: 1 }), channel,
  d('promoPeriod', 'Periode promo', 'TEXT', REQ),
  d('regularDiscount', 'Diskon reguler', 'TEXT'),
  d('principalMechanism', 'Mekanisme promo - budget principal', 'TEXTAREA', REQ),
  d('distributorMechanism', 'Mekanisme promo - budget distributor', 'TEXTAREA'),
  d('endUserPromo', 'Total promosi for end user', 'TEXT'),
  d('estimatedSales', 'Estimasi sales selama promo', 'CURRENCY', { required: true, semantic: 'TARGET_SALES' }),
  d('principalBudget', 'Estimasi budget yang dikeluarkan principal', 'CURRENCY', { required: true, semantic: 'AMOUNT' }),
  d('salesHistory', 'Histori sales 3 bulan terakhir', 'CURRENCY', { semantic: 'AVG_SALES' }),
  d('compensation', 'Kompensasi promosi yang didapat', 'TEXTAREA'),
  remarks,
];

const sec = (title: string, x: Partial<SectionConfig> = {}): SectionConfig => ({ title, city: 'optional', outlet: 'required', brand: 'required', minRows: 1, ...x });
const PLAN = sec('Lampiran: target & biaya per bulan', { city: 'hidden', outlet: 'hidden', minRows: 0 });

const INVOICE = 'Melampirkan kuitansi/invoice ASLI atas nama PT Ore International Distribution';
const taxTerms = (remark: string) => [
  `Jika outlet berbentuk badan dan PKP, maka outlet wajib melampirkan faktur pajak atas nama PT Ore International Distribution dengan remarks ${remark} dan outlet akan dikenakan PPh 23 sebesar 2%`,
  'Jika outlet berbentuk badan dan Non PKP, maka outlet tidak wajib melampirkan faktur pajak dan akan dikenakan PPh 23 sebesar 2%',
  `Jika outlet berbentuk OP (Orang Pribadi) dan PKP, maka outlet wajib melampirkan faktur pajak dengan remarks ${remark} dan dikenakan PPh 21 dengan tarif progresif`,
  'Jika outlet berbentuk OP (Orang Pribadi) dan Non PKP, maka tidak wajib melampirkan faktur pajak dan akan dikenakan PPh 21 dengan tarif progresif',
  'Jika outlet memiliki suket, maka PPh dikenakan tarif final sebesar 0,5%. Jika outlet memiliki SKB, maka tidak dikenakan tarif PPh',
];
const listingTerms = [
  `${INVOICE} (lengkap dengan keterangan jumlah & nama SKU yang dilisting)`,
  'Melampirkan faktur copy first PO dari outlet', 'Melampirkan foto soft copy pajangan di outlet',
  ...taxTerms('Listing Fee'), 'Melampirkan rekapan sell in',
];
const promoTerms = [INVOICE, 'Melampirkan data sales untuk produk yang terjual', 'Rafaksi/Diskon bukan merupakan objek pajak (baik PPN maupun PPh)'];

const REGIONAL = ['ASM', 'RSM'];
export interface TypeDef {
  code: string; numberCode: string; name: string; sheet: string; vat?: boolean;
  sections: TemplateSections; fields: FormField[]; claimTerms: string[]; flow: string[];
  requiredAttachments?: { category: string; min: number }[];
}
export const PPL_TYPES: TypeDef[] = [
  { code: 'LISTING_NOO', numberCode: 'NOO', name: 'Listing NOO', sheet: 'Listing_NOO', vat: true, sections: { DETAIL: sec('Outlet & produk listing') },
    fields: listing([d('salesPerMonth', 'Estimasi sales / bulan', 'CURRENCY', { required: true, semantic: 'TARGET_SALES' })]), claimTerms: listingTerms, flow: [...REGIONAL, 'RTM', 'HOS'] },
  { code: 'LISTING_NOP', numberCode: 'NOP', name: 'Listing NOP', sheet: 'Listing_NOP', vat: true, sections: { DETAIL: sec('Outlet & produk listing') },
    fields: listing([d('avgSellIn', 'AVG sales 3 bulan sell in (PO)', 'CURRENCY', { required: true, semantic: 'AVG_SALES' }), d('skuListed', 'Total SKU yang sudah dilisting', 'NUMBER', { min: 0 })]),
    claimTerms: listingTerms, flow: [...REGIONAL, 'RTM', 'HOS'] },
  { code: 'RENTAL', numberCode: 'RENTAL', name: 'Rental Space', sheet: 'Rental Space', vat: true, sections: { DETAIL: sec('Outlet & biaya sewa'), SCHEDULE: PLAN },
    fields: [h('programType', 'Jenis program', 'TEXT', REQ), ...rental, ...rentalPlan],
    claimTerms: [INVOICE, 'Melampirkan hard copy mailer atau foto display', ...taxTerms('COC/End Gondola/Mailer')], flow: [...REGIONAL, 'RTM', 'HOS'] },
  { code: 'BRANDING', numberCode: 'BRANDING', name: 'Branding Visibility', sheet: 'Branding Visibility', vat: true, sections: { DETAIL: sec('Outlet & biaya branding'), SCHEDULE: PLAN },
    fields: [h('brandingType', 'Jenis branding', 'TEXT', REQ), ...rental, ...rentalPlan], claimTerms: promoTerms, flow: [...REGIONAL, 'RTM', 'HOS'] },
  { code: 'ENTERTAINMENT', numberCode: 'ENT', name: 'Entertainment', sheet: 'Entertainment', sections: { DETAIL: sec('Outlet & biaya') },
    fields: [d('estimatedCost', 'Estimasi biaya', 'CURRENCY', { required: true, semantic: 'AMOUNT' }), d('monthlySales', 'Omzet / bulan', 'CURRENCY', { semantic: 'AVG_SALES' }), d('remarks', 'Keterangan', 'TEXTAREA', REQ)],
    claimTerms: [INVOICE, 'Melampirkan foto/video'], flow: [...REGIONAL, 'RTM', 'HOS'] },
  { code: 'EVENT', numberCode: 'EVENT', name: 'Event', sheet: 'Event', sections: { DETAIL: sec('Estimasi biaya promosi', { outlet: 'hidden', city: 'hidden', brand: 'optional' }) },
    fields: [
      h('eventName', 'Nama kegiatan', 'TEXT', REQ), h('branch', 'Cabang', 'TEXT'), h('venue', 'Tempat pelaksanaan', 'TEXT', REQ), h('address', 'Alamat', 'TEXTAREA', REQ),
      h('eventHours', 'Pukul', 'TEXT'), h('contactPerson', 'Contact person', 'TEXT', REQ), h('productFocus', 'Product focus', 'TEXTAREA', REQ),
      h('coverage', 'Jangkauan area', 'TEXT'), h('strategy', 'Strategi promosi', 'TEXTAREA', REQ), h('material', 'Materi promosi (POS material)', 'TEXTAREA'),
      h('audience', 'Audiens (segmen & jumlah)', 'TEXTAREA'), h('targetSales', 'Estimasi target penjualan', 'CURRENCY', { required: true, semantic: 'TARGET_SALES' }),
      h('benefit', 'Benefit sponsorship', 'TEXTAREA'), h('gimmick', 'Gimmick / program promo yang diberikan', 'TEXTAREA'), h('eventPic', 'PIC event', 'TEXT', REQ),
      d('description', 'Deskripsi', 'TEXT', REQ), d('cost', 'Biaya', 'CURRENCY', { required: true, semantic: 'AMOUNT' }),
    ], claimTerms: [], flow: [...REGIONAL, 'BRAND_ACTIVATION', 'RTM', 'HOS'] },
  { code: 'BA', numberCode: 'BA', name: 'Beauty Advisor (BA)', sheet: 'BA', sections: { DETAIL: sec('Outlet & rencana penempatan BA') },
    fields: [d('justification', 'Dasar pertimbangan', 'TEXTAREA', REQ), d('competitors', 'Data kompetitor (brand & target)', 'TEXTAREA'),
      d('targetSales', 'Target BA / bulan (HET sales)', 'CURRENCY', { required: true, semantic: 'TARGET_SALES' }), d('placement', 'Rencana penempatan', 'TEXTAREA', REQ),
      d('salary', 'Salary BA (sesuai UMK)', 'CURRENCY', { required: true, semantic: 'AMOUNT' }), ...history, remarks],
    claimTerms: ['Pengajuan BA wajib melampirkan SKP'], requiredAttachments: [{ category: 'skp', min: 1 }], flow: [...REGIONAL, 'MD_MANAGER', 'HOS'] },
  { code: 'SALES_EXCLUSIVE', numberCode: 'SE', name: 'Sales Exclusive (SE)', sheet: 'SE', sections: { DETAIL: sec('Distributor & biaya SE', { outlet: 'hidden', brand: 'hidden', city: 'required' }) },
    fields: [d('distributorName', 'Nama distributor', 'TEXT', REQ), ...history,
      d('seCount', 'Jumlah SE', 'NUMBER', { required: true, min: 1 }), d('umk', 'UMK area', 'CURRENCY', REQ), d('totalUmk', 'Total biaya UMK', 'FORMULA', calc('seCount*umk', 'CURRENCY')),
      d('dailyAllowance', 'Uang harian (1 HK)', 'CURRENCY', REQ), d('allowance25', 'Uang harian (25 HK)', 'FORMULA', calc('dailyAllowance*25', 'CURRENCY')),
      d('totalCost', 'Total biaya', 'FORMULA', calc('totalUmk+allowance25', 'CURRENCY', { semantic: 'AMOUNT' })),
      d('costRatio', 'Cost ratio', 'FORMULA', calc('totalCost/avgSales', 'PERCENT')), remarks],
    claimTerms: [INVOICE, 'Melampirkan data sales untuk produk yang terjual', 'Distributor wajib melampirkan faktur pajak atas nama PT Ore International Distribution dengan remarks MANAGEMENT FEE SD (jika berupa support diskon/rafaksi) dan akan dikenakan PPh 23 sebesar 2%'],
    flow: [...REGIONAL, 'HOS'] },
  { code: 'RAFAKSI', numberCode: 'RAF', name: 'Promo / Rafaksi', sheet: 'Rafaksi', sections: { DETAIL: sec('Outlet & mekanisme promo') }, fields: promo, claimTerms: promoTerms, flow: [...REGIONAL, 'SENIOR_TRADE_MARKETING', 'RTM', 'HOS'] },
  { code: 'SPONSORSHIP', numberCode: 'SPONSOR', name: 'Sponsorship', sheet: 'Sponsorship2', sections: { DETAIL: sec('Outlet & mekanisme promo') }, fields: promo, claimTerms: promoTerms, flow: [...REGIONAL, 'SENIOR_TRADE_MARKETING', 'RTM', 'HOS'] },
  { code: 'SAMPLE', numberCode: 'SAMPLE', name: 'Sample / Tester', sheet: 'SAMPEL', sections: { DETAIL: sec('Item sample', { outlet: 'hidden' }) },
    fields: [d('sku', 'Kode SKU', 'TEXT', REQ), d('itemName', 'Nama item', 'TEXT', REQ), d('qty', 'Qty', 'NUMBER', { required: true, min: 1 }), d('het', 'HET', 'CURRENCY', REQ),
      d('totalHet', 'Total HET', 'FORMULA', calc('qty*het', 'CURRENCY', { semantic: 'AMOUNT' })), remarks],
    claimTerms: [], flow: [...REGIONAL, 'RTM', 'HOS'] },
];

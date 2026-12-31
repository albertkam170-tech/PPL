import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { ATTACHMENT_CATEGORIES, type AttachmentCategory, type FormField, type TemplateSections } from '@ppl/shared';
import type { FullPpl, PplRepository } from './ppl.repository';
import { toFields } from './ppl.service';

const n = (v: unknown, digits = 0) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(Number(v));
const day = (d: Date | null) => (d ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' }).format(d) : '-');
const stamp = (d: Date | null) => (d ? `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(d)} WIB` : '-');
export function display(f: FormField, v: unknown): string {
  if (v === null || v === undefined || v === '') return '-';
  const kind = f.type === 'FORMULA' ? f.format ?? 'NUMBER' : f.type;
  if (kind === 'CURRENCY') return `Rp ${n(v)}`;
  if (kind === 'PERCENT') return `${n(f.type === 'FORMULA' ? Number(v) * 100 : v, 2)}%`;
  if (kind === 'NUMBER') return n(v, 2);
  if (kind === 'BOOLEAN') return v ? 'Ya' : 'Tidak';
  return String(v);
}
const STEP = { APPROVED: 'Disetujui', REJECTED: 'Ditolak', REVISION: 'Revisi', SKIPPED: 'Dilewati', PENDING: 'Menunggu', WAITING: 'Belum giliran', CANCELLED: 'Dibatalkan' } as const;
const STATUS = { DRAFT: 'DRAFT', IN_APPROVAL: 'DALAM PROSES APPROVAL', REVISION_REQUIRED: 'PERLU REVISI', APPROVED: 'DISETUJUI', REJECTED: 'DITOLAK', CANCELLED: 'DIBATALKAN' } as const;

export function pplPdf(p: FullPpl): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: p.pplNumber, Author: 'PPL Management System' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((ok, no) => { doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', no); });
  const left = 40; const width = doc.page.width - 80; const bottom = () => doc.page.height - 60;
  const room = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };
  const heading = (t: string) => { room(50); doc.moveDown(0.8).font('Helvetica-Bold').fontSize(11).fillColor('#1f2937').text(t, left); doc.moveTo(left, doc.y + 2).lineTo(left + width, doc.y + 2).lineWidth(0.7).strokeColor('#9ca3af').stroke(); doc.moveDown(0.5); };
  const row = (label: string, value: string, x = left, w = width) => {
    const lw = 150;
    doc.fontSize(9).font('Helvetica');
    const h = Math.max(doc.heightOfString(value || '-', { width: w - lw - 8 }), doc.heightOfString(label, { width: lw }));
    // A long text flows over the page by itself; a short row stays in one piece.
    if (h < 300) room(h);
    const y = doc.y;
    doc.fillColor('#4b5563').text(label, x, y, { width: lw });
    doc.fillColor('#111827').text(value || '-', x + lw + 8, y, { width: w - lw - 8 });
    doc.x = left; if (h < 300) doc.y = y + h + 3;
  };
  const fields = toFields(p.template.fields);
  const sections = p.template.sections as TemplateSections;

  doc.font('Helvetica-Bold').fontSize(9).fillColor('#4b5563').text('PT ORE INTERNATIONAL DISTRIBUTION', left, 40);
  doc.fontSize(16).fillColor('#111827').text(`PPL ${p.pplType.name.toUpperCase()}`);
  doc.fontSize(11).text(p.pplNumber);
  doc.font('Helvetica').fontSize(9).text(`Status: ${STATUS[p.status]}   |   Revisi: ${p.revisionNo}   |   Diajukan: ${stamp(p.submittedAt)}`);

  heading('Pengajuan');
  row('Perihal', p.title); row('Pengaju', p.requester.fullName); row('Zone / region / kota', `${p.city.region.zone.name} / ${p.city.region.name} / ${p.city.name}`);
  row('Periode', `${day(p.periodStart)} - ${day(p.periodEnd)}`);
  if (p.previousPpl) row('Perpanjangan dari', p.previousPpl.pplNumber);
  row('Latar belakang', p.background ?? ''); row('Tujuan', p.purpose ?? '');
  if (p.notes) row('Catatan', p.notes);
  const hd = p.headerData as Record<string, unknown>;
  for (const f of fields.filter((x) => x.section === 'HEADER')) row(f.label, display(f, hd[f.key]));

  for (const s of ['DETAIL', 'SCHEDULE'] as const) {
    const lines = p.details.filter((l) => l.section === s);
    if (!lines.length) continue;
    heading(sections[s]?.title ?? s);
    for (const l of lines) {
      room(60);
      const name = [l.outlet?.code, l.outlet?.name ?? l.outletName, l.brand?.name, l.city?.name].filter(Boolean).join(' - ');
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827').text(`${l.lineNo}. ${name}`, left); doc.moveDown(0.2);
      const data = l.data as Record<string, unknown>;
      for (const f of fields.filter((x) => x.section === s)) if (data[f.key] !== null && data[f.key] !== undefined && data[f.key] !== '') row(f.label, display(f, data[f.key]), left + 12, width - 12);
      doc.moveDown(0.4);
    }
  }
  heading('Biaya');
  row('Biaya (exclude VAT)', `Rp ${n(p.amount)}`);
  if (Number(p.vatRate) > 0) row(`VAT ${n(Number(p.vatRate) * 100, 2)}%`, `Rp ${n(p.vatAmount)}`);
  row('Total', `Rp ${n(p.totalAmount)}`);
  if (p.targetSales) row('Target sales', `Rp ${n(p.targetSales)}`);
  if (p.costRatio) row('Cost ratio terhadap target', `${n(Number(p.costRatio) * 100, 2)}%`);
  if (p.taxObject) row('Objek pajak', `${p.taxObject.category} - ${p.taxObject.name}`);

  const files = p.attachments.filter((a) => a.isCurrent && a.category !== 'approval-document');
  if (files.length) { heading('Lampiran'); for (const a of files) row(ATTACHMENT_CATEGORIES[a.category as AttachmentCategory] ?? a.category, `${a.file.originalFilename} (v${a.version}, SHA-256 ${a.file.sha256.slice(0, 16)}...)`); }
  heading('Approval');
  for (const s of p.instances[0]?.steps ?? []) {
    const d = s.approvals[s.approvals.length - 1];
    row(`${s.sequence}. ${s.name}`, `${STEP[s.status]}${s.approver ? ` - ${d?.approver.fullName ?? s.approver.fullName}` : ''}${d ? ` - ${stamp(d.createdAt)}` : ''}${s.skipReason ? ` (${s.skipReason})` : ''}${d?.comment ? `\nCatatan: ${d.comment}` : ''}`);
  }
  if (!p.instances.length) row('Belum diajukan', '-');
  const terms = p.template.claimTerms as string[];
  if (terms.length) { heading('Mekanisme klaim'); doc.font('Helvetica').fontSize(8.5).fillColor('#111827'); terms.forEach((t, i) => { room(24); doc.text(`${i + 1}. ${t}`, left, doc.y, { width }); }); }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // otherwise writing in the footer adds a page
    doc.font('Helvetica').fontSize(7.5).fillColor('#6b7280').text(`${p.pplNumber} - dibuat oleh sistem ${stamp(new Date())} - halaman ${i + 1} / ${range.count}`, left, doc.page.height - 35, { width, align: 'center', lineBreak: false });
  }
  doc.end();
  return done;
}

export async function pplExcel(rows: Awaited<ReturnType<PplRepository['list']>>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('PPL', { views: [{ state: 'frozen', ySplit: 1 }] });
  const local = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3_600_000) : null); // Excel has no time zones: write Jakarta time
  const rp = '#,##0'; const dt = 'dd/mm/yyyy hh:mm';
  ws.columns = [
    { header: 'No PPL', key: 'no', width: 22 }, { header: 'Jenis', key: 'type', width: 20 }, { header: 'Perihal', key: 'title', width: 40 }, { header: 'Status', key: 'status', width: 18 }, { header: 'Revisi', key: 'rev', width: 8 },
    { header: 'Zone', key: 'zone', width: 9 }, { header: 'Region', key: 'region', width: 16 }, { header: 'Kota', key: 'city', width: 16 }, { header: 'Pengaju', key: 'by', width: 26 },
    { header: 'Brand', key: 'brand', width: 24 }, { header: 'Biaya (excl. VAT)', key: 'amount', width: 18, style: { numFmt: rp } }, { header: 'VAT', key: 'vat', width: 15, style: { numFmt: rp } }, { header: 'Total', key: 'total', width: 18, style: { numFmt: rp } },
    { header: 'Realisasi', key: 'actual', width: 18, style: { numFmt: rp } }, { header: 'Target sales', key: 'target', width: 18, style: { numFmt: rp } }, { header: 'Cost ratio', key: 'cr', width: 11, style: { numFmt: '0.00%' } },
    { header: 'Menunggu', key: 'wait', width: 34 }, { header: 'Diajukan (WIB)', key: 'sub', width: 18, style: { numFmt: dt } }, { header: 'Selesai (WIB)', key: 'end', width: 18, style: { numFmt: dt } },
  ];
  for (const r of rows) {
    const step = r.instances[0]?.steps[0];
    const actual = r.budgets.filter((b) => b.actualAmount !== null);
    ws.addRow({ no: r.pplNumber, type: r.pplType.name, title: r.title, status: r.status, rev: r.revisionNo, zone: r.city.region.zone.name, region: r.city.region.name, city: r.city.name, by: r.requester.fullName,
      brand: r.budgets.map((b) => b.brand?.name).filter(Boolean).join(', '), amount: Number(r.amount), vat: Number(r.vatAmount), total: Number(r.totalAmount), actual: actual.length ? actual.reduce((s, b) => s + Number(b.actualAmount), 0) : null,
      target: r.targetSales === null ? null : Number(r.targetSales), cr: r.costRatio === null ? null : Number(r.costRatio), wait: step ? `${step.name}: ${step.approver?.fullName ?? '-'}` : null, sub: local(r.submittedAt), end: local(r.completedAt) });
  }
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: ws.columns.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

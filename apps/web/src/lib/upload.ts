import { FILE_TYPES, extensionOf } from '@ppl/shared';
import { api } from './api';

type Ticket = { fileId: string } & ({ mode: 'single'; url: string; headers: Record<string, string> } | { mode: 'multipart'; partSize: number; partUrls: string[] });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
function put(url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void): Promise<string> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => (x.status < 300 ? ok(x.getResponseHeader('etag') ?? '') : no(new Error('The file storage refused the upload. Please try again.')));
    x.onerror = () => no(new Error('The upload was interrupted. Check the connection and try again.'));
    x.send(body);
  });
}
/** Checksum, authorisation, direct upload to S3, then confirmation. */
export async function uploadFile(o: { pplId: string; category: string; file: File; replacesAttachmentId?: string; onProgress?: (p: number) => void }) {
  const { file } = o;
  const mimeType = FILE_TYPES[extensionOf(file.name)]?.[0];
  if (!mimeType) throw new Error(`Allowed file types: ${Object.keys(FILE_TYPES).join(', ')}`);
  const sha256 = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  const t = await api.post<Ticket>('/files/uploads', { pplId: o.pplId, category: o.category, filename: file.name, mimeType, size: file.size, sha256, replacesAttachmentId: o.replacesAttachmentId ?? null });
  const report = (n: number) => o.onProgress?.(Math.min(99, Math.round((n / file.size) * 100)));
  let parts: { partNumber: number; etag: string }[] | undefined;
  if (t.mode === 'single') await put(t.url, file, t.headers, report);
  else {
    const sent = t.partUrls.map(() => 0);
    const queue = t.partUrls.map((url, i) => ({ url, i }));
    parts = [];
    const worker = async () => {
      for (let j = queue.shift(); j; j = queue.shift()) {
        const { url, i } = j;
        const blob = file.slice(i * t.partSize, (i + 1) * t.partSize);
        const go = () => put(url, blob, {}, (n) => { sent[i] = n; report(sent.reduce((a, b) => a + b, 0)); });
        parts!.push({ partNumber: i + 1, etag: await go().catch(go) }); // one retry per part
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  return api.post<{ id: string; scanStatus: string }>(`/files/uploads/${t.fileId}/confirm`, { parts });
}

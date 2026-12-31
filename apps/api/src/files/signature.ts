/** Compares the real content of a file with its extension, chunk by chunk. */
const starts = (b: Buffer, hex: string, at = 0) => b.subarray(at, at + hex.length / 2).toString('hex') === hex;
export class SignatureCheck {
  private head = Buffer.alloc(0);
  private tail = Buffer.alloc(0);
  private readonly seen = new Set<string>();
  constructor(private readonly ext: string) {}
  write(c: Buffer) {
    if (this.head.length < 16) this.head = Buffer.concat([this.head, c.subarray(0, 16)]);
    if (this.ext === 'xlsx' || this.ext === 'docx') {
      const b = Buffer.concat([this.tail, c]);
      // Names of zip entries are stored uncompressed.
      for (const n of ['[Content_Types].xml', 'xl/workbook', 'word/document', 'vbaProject.bin']) if (b.includes(n)) this.seen.add(n);
      this.tail = b.subarray(-32);
    }
  }
  /** Returns a problem, or null when the content matches. */
  finish(): string | null {
    const h = this.head;
    const zip = (part: string) => starts(h, '504b0304') && this.seen.has('[Content_Types].xml') && this.seen.has(part);
    const rules: Record<string, () => boolean> = {
      jpg: () => starts(h, 'ffd8ff'), jpeg: () => starts(h, 'ffd8ff'), png: () => starts(h, '89504e470d0a1a0a'),
      webp: () => starts(h, '52494646') && starts(h, '57454250', 8), pdf: () => starts(h, '255044462d'),
      xls: () => starts(h, 'd0cf11e0a1b11ae1'), doc: () => starts(h, 'd0cf11e0a1b11ae1'),
      xlsx: () => zip('xl/workbook'), docx: () => zip('word/document'),
    };
    const ok = rules[this.ext]?.() ?? false;
    if (!ok) return `The content is not a valid .${this.ext} file`;
    return this.seen.has('vbaProject.bin') ? 'Documents with macros are not allowed' : null;
  }
}

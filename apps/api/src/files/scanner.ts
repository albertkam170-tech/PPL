import net from 'node:net';
import { env } from '../common/env';
import type { S3Service } from './s3.service';

export type ScanResult = { status: 'PENDING' | 'CLEAN' | 'INFECTED' | 'ERROR'; detail?: string };
/** A sink receives the bytes while the file is being verified. */
export interface ScanSink { write(c: Buffer): Promise<void> | void; finish(): Promise<ScanResult> }
export interface MalwareScanner { open(): ScanSink; /** For scanners that work inside AWS and report later. */ poll?(key: string): Promise<ScanResult> }

/** Speaks clamd's INSTREAM protocol. */
class ClamAv implements MalwareScanner {
  open(): ScanSink {
    const sock = net.connect(env.CLAMAV_PORT, env.CLAMAV_HOST);
    sock.setTimeout(60_000, () => sock.destroy(new Error('clamd timed out')));
    let reply = '';
    let error: Error | null = null;
    sock.on('data', (d) => { reply += d.toString(); });
    const closed = new Promise<void>((ok) => { sock.on('error', (e) => { error = e; }); sock.on('close', () => ok()); });
    sock.write('zINSTREAM\0');
    const send = (b: Buffer) => new Promise<void>((ok) => { if (sock.destroyed || sock.write(b)) return ok(); sock.once('drain', ok); sock.once('close', () => ok()); });
    const len = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
    return {
      write: async (c) => { if (c.length) await send(Buffer.concat([len(c.length), c])); },
      finish: async () => {
        await send(len(0));
        await closed;
        const text = reply.replace(/\0/g, '').trim();
        if (/^stream: OK$/.test(text)) return { status: 'CLEAN' };
        const m = /^stream: (.+) FOUND$/.exec(text);
        return m ? { status: 'INFECTED', detail: m[1] } : { status: 'ERROR', detail: (error?.message ?? text) || 'No answer from clamd' };
      },
    };
  }
}

/** GuardDuty Malware Protection for S3 writes its verdict as an object tag. */
class GuardDuty implements MalwareScanner {
  constructor(private readonly s3: S3Service) {}
  open(): ScanSink { return { write: () => undefined, finish: async () => ({ status: 'PENDING' }) }; }
  async poll(key: string): Promise<ScanResult> {
    const v = (await this.s3.tags(key)).GuardDutyMalwareScanStatus;
    if (!v) return { status: 'PENDING' };
    return { status: v === 'NO_THREATS_FOUND' ? 'CLEAN' : v === 'THREATS_FOUND' ? 'INFECTED' : 'ERROR', detail: v };
  }
}

/** Development only (env.ts refuses it elsewhere): recognises just the standard EICAR test string. */
class Eicar implements MalwareScanner {
  open(): ScanSink {
    const needle = Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
    let tail = Buffer.alloc(0);
    let hit = false;
    return {
      write: (c) => { const b = Buffer.concat([tail, c]); hit ||= b.includes(needle); tail = b.subarray(-needle.length); },
      finish: async () => (hit ? { status: 'INFECTED', detail: 'EICAR-Test-File' } : { status: 'CLEAN' }),
    };
  }
}
export const createScanner = (s3: S3Service, kind = env.MALWARE_SCANNER): MalwareScanner => kind === 'clamav' ? new ClamAv() : kind === 'guardduty' ? new GuardDuty(s3) : new Eicar();

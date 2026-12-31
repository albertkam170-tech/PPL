import { cn } from '@/lib/utils';
const tones = { neutral: 'bg-muted text-foreground', info: 'bg-[#e3effd] text-[#0f4a96]', good: 'bg-[#e0f4e2] text-[#006c10]', warn: 'bg-[#fdf0cf] text-[#6b4700]', bad: 'bg-[#fbe3e3] text-[#8f1b1c]' };
export type Tone = keyof typeof tones;
export const Badge = ({ tone = 'neutral', className, ...p }: React.ComponentProps<'span'> & { tone?: Tone }) => <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium', tones[tone], className)} {...p} />;
const status: Record<string, [string, Tone]> = {
  DRAFT: ['Draft', 'neutral'], IN_APPROVAL: ['In approval', 'info'], REVISION_REQUIRED: ['Revision required', 'warn'], APPROVED: ['Approved', 'good'], REJECTED: ['Rejected', 'bad'], CANCELLED: ['Cancelled', 'neutral'],
  WAITING: ['Not started', 'neutral'], PENDING: ['Waiting', 'info'], REVISION: ['Revision', 'warn'], SKIPPED: ['Skipped', 'neutral'], PUBLISHED: ['Published', 'good'], ARCHIVED: ['Archived', 'neutral'],
};
export const statusLabel = (s: string) => status[s]?.[0] ?? s;
export const StatusBadge = ({ value }: { value: string }) => <Badge tone={status[value]?.[1]}>{statusLabel(value)}</Badge>;

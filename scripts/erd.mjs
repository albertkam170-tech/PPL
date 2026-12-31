// Writes docs/ERD.md from the Prisma schema: npm run docs:erd
import { writeFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';
const { models } = Prisma.dmmf.datamodel;
const table = Object.fromEntries(models.map((m) => [m.name, m.dbName ?? m.name]));
const GROUPS = {
  'Users and access': ['users', 'roles', 'permissions', 'role_permissions', 'user_roles', 'refresh_tokens'],
  'Areas and master data': ['zones', 'regions', 'cities', 'pic_areas', 'outlets', 'brands', 'tax_objects', 'system_settings'],
  'Form and workflow definitions': ['ppl_types', 'ppl_templates', 'ppl_template_fields', 'ppl_workflows', 'ppl_workflow_versions', 'ppl_workflow_steps', 'ppl_approver_mappings', 'ppl_number_sequences'],
  'Requests and approvals': ['ppl_headers', 'ppl_details', 'ppl_budgets', 'ppl_revisions', 'ppl_workflow_instances', 'ppl_workflow_instance_steps', 'ppl_approvals'],
  'Documents, notifications, audit': ['file_objects', 'ppl_attachments', 'ppl_notifications', 'audit_logs'],
};
const AUDIT = new Set(['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'createdById', 'updatedById']);
const missing = Object.values(table).filter((t) => !Object.values(GROUPS).flat().includes(t));
if (missing.length) throw new Error(`Add to a group: ${missing}`);
let md = '# Entity relationship diagram\n\nGenerated from `apps/api/prisma/schema.prisma` by `npm run docs:erd`. Primary keys are UUIDs, times are TIMESTAMPTZ and money is NUMERIC. The columns created_at, updated_at, created_by and updated_by are left out here.\n';
for (const [name, tables] of Object.entries(GROUPS)) {
  md += `\n## ${name}\n\n\`\`\`mermaid\nerDiagram\n`;
  for (const t of tables) {
    const m = models.find((x) => table[x.name] === t);
    const fks = new Set(m.fields.flatMap((f) => f.relationFromFields ?? []));
    md += `  ${t} {\n${m.fields.filter((f) => f.kind !== 'object' && !AUDIT.has(f.name)).map((f) => `    ${f.type}${f.isList ? '_list' : ''} ${f.dbName ?? f.name}${f.isId ? ' PK' : fks.has(f.name) ? ' FK' : f.isUnique ? ' UK' : ''}`).join('\n')}\n  }\n`;
    for (const f of m.fields.filter((x) => x.relationFromFields?.length && !AUDIT.has(x.relationFromFields[0]))) {
      const back = models.find((x) => x.name === f.type).fields.find((x) => x.relationName === f.relationName && x !== f);
      md += `  ${table[f.type]} ${f.isRequired ? '||' : '|o'}--${back?.isList === false ? 'o|' : 'o{'} ${t} : ${f.name}\n`;
    }
  }
  md += '```\n';
}
writeFileSync('docs/ERD.md', md);
console.log(`docs/ERD.md: ${models.length} tables`);

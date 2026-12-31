// Runs one SQL text against the development database: node scripts/sql.mjs "SELECT 1"
import { PrismaClient } from '@prisma/client';
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL ?? 'postgresql://ppl:ppl_dev_password@127.0.0.1:5434/ppl' });
try { console.table(await db.$queryRawUnsafe(process.argv[2])); } finally { await db.$disconnect(); }

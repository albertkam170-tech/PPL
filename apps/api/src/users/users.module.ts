import { Controller, Get, HttpCode, Injectable, Module, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { pageSchema, PERMISSIONS, rolePermissionsSchema, setPasswordSchema, userSchema } from '@ppl/shared';
import { Actor, Can, CurrentActor, DocBody, fail, Id, page, ZBody, ZQuery } from '../common/http';
import { AuditService } from '../common/audit.service';
import { PrismaService, Repository, Tx } from '../common/prisma.service';
import { AuthService } from '../auth/auth.service';

const listQuery = pageSchema.extend({ roleId: z.uuid().optional() });
type UserInput = z.output<typeof userSchema>;

@Injectable()
export class UsersRepository extends Repository {
  constructor(p: PrismaService) { super(p); }
  async list(q: z.output<typeof listQuery>) {
    const like = q.search ? { contains: q.search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : null;
    const where: Prisma.UserWhereInput = { deletedAt: null, ...(q.roleId ? { roles: { some: { roleId: q.roleId } } } : {}), ...(like ? { OR: [{ fullName: like }, { username: like }, { email: like }] } : {}) };
    const [rows, total] = await Promise.all([this.prisma.user.findMany({ where, orderBy: { fullName: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { roles: { include: { role: { select: { id: true, code: true, name: true } } } } } }), this.prisma.user.count({ where })]);
    const items = rows.map((u) => ({ id: u.id, username: u.username, fullName: u.fullName, email: u.email, isActive: u.isActive, hasPassword: !!u.passwordHash, lockedUntil: u.lockedUntil, lastLoginAt: u.lastLoginAt, roles: u.roles.map((r) => r.role) }));
    return page(items, total, q);
  }
  /** Names only, for pick lists. */
  options() { return this.prisma.user.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, roles: { select: { role: { select: { code: true } } } } } }); }
  roles() { return this.prisma.role.findMany({ orderBy: { name: 'asc' }, include: { permissions: { select: { permission: { select: { code: true } } } }, _count: { select: { users: true } } } }); }
  activeAdmins(tx: Tx) { return tx.user.count({ where: { isActive: true, deletedAt: null, roles: { some: { role: { code: 'ADMIN' } } } } }); }
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, readonly repo: UsersRepository, private readonly audit: AuditService, private readonly auth: AuthService) {}
  async save(id: string | null, { roleIds, ...b }: UserInput, a: Actor) {
    if (id === a.user.id && !b.isActive) throw fail.bad('SELF', 'You cannot disable your own account');
    return this.prisma.$transaction(async (tx) => {
      const data = { ...b, email: b.email ?? null };
      const u = id ? await tx.user.update({ where: { id, deletedAt: null }, data: { ...data, updatedBy: a.user.id } }) : await tx.user.create({ data: { ...data, createdBy: a.user.id } });
      const before = (await tx.userRole.findMany({ where: { userId: u.id } })).map((r) => r.roleId);
      await tx.userRole.deleteMany({ where: { userId: u.id } });
      await tx.userRole.createMany({ data: [...new Set(roleIds)].map((roleId) => ({ userId: u.id, roleId, createdBy: a.user.id })) });
      if (!(await this.repo.activeAdmins(tx))) throw fail.conflict('LAST_ADMIN', 'At least one active administrator is needed');
      if (!b.isActive) await tx.refreshToken.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(a, id ? 'USER_UPDATE' : 'USER_CREATE', 'users', u.id, { ...data, rolesBefore: before, rolesAfter: roleIds }, tx);
      return { id: u.id };
    });
  }
  async setPassword(id: string, password: string, a: Actor) {
    await this.prisma.user.findFirstOrThrow({ where: { id, deletedAt: null } });
    await this.auth.setPassword(id, password, true, a);
  }
  async setPermissions(id: string, codes: string[], a: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { id } });
      if (role.code === 'ADMIN' && !['user.manage', 'role.manage'].every((c) => codes.includes(c))) throw fail.conflict('LAST_ADMIN', 'The administrator role must keep user and role management');
      const perms = await tx.permission.findMany({ where: { code: { in: codes } } });
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id, createdBy: a.user.id })) });
      await this.audit.log(a, 'ROLE_PERMISSIONS', 'roles', id, { role: role.code, permissions: codes }, tx);
    });
  }
}

@ApiTags('Users and roles') @ApiBearerAuth() @Controller()
export class UsersController {
  constructor(private readonly s: UsersService) {}
  @Get('users') @Can('user.manage') list(@ZQuery(listQuery) q: z.output<typeof listQuery>) { return this.s.repo.list(q); }
  @Get('users/options') @Can('user.manage', 'workflow.manage', 'master.manage') async options() { return (await this.s.repo.options()).map((u) => ({ id: u.id, fullName: u.fullName, roles: u.roles.map((r) => r.role.code) })); }
  @Post('users') @Can('user.manage') @DocBody(userSchema) create(@ZBody(userSchema) b: UserInput, @CurrentActor() a: Actor) { return this.s.save(null, b, a); }
  @Put('users/:id') @Can('user.manage') @DocBody(userSchema) update(@Id() id: string, @ZBody(userSchema) b: UserInput, @CurrentActor() a: Actor) { return this.s.save(id, b, a); }
  /** Sets a temporary password; the user must change it at the next sign-in. */
  @Post('users/:id/password') @Can('user.manage') @HttpCode(204) @DocBody(setPasswordSchema) password(@Id() id: string, @ZBody(setPasswordSchema) b: { password: string }, @CurrentActor() a: Actor) { return this.s.setPassword(id, b.password, a); }
  @Get('roles') @Can('user.manage', 'role.manage', 'workflow.manage') async roles() { return (await this.s.repo.roles()).map(({ permissions, _count, ...r }) => ({ ...r, users: _count.users, permissions: permissions.map((p) => p.permission.code) })); }
  @Get('permissions') @Can('role.manage') permissions() { return Object.entries(PERMISSIONS).map(([code, description]) => ({ code, description })); }
  @Put('roles/:id/permissions') @Can('role.manage') @HttpCode(204) @DocBody(rolePermissionsSchema) setPermissions(@Id() id: string, @ZBody(rolePermissionsSchema) b: { permissions: string[] }, @CurrentActor() a: Actor) { return this.s.setPermissions(id, b.permissions, a); }
}
@Module({ controllers: [UsersController], providers: [UsersRepository, UsersService] })
export class UsersModule {}

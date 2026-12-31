import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Repository } from '../common/prisma.service';

@Injectable()
export class AuthRepository extends Repository {
  constructor(p: PrismaService) { super(p); }
  findForLogin(username: string) {
    const v = username.trim().toLowerCase();
    return this.prisma.user.findFirst({ where: { deletedAt: null, OR: [{ username: v }, { email: v }] } });
  }
  findWithPermissions(id: string) {
    return this.prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } });
  }
  async recordFailure(id: string, max: number, minutes: number) {
    await this.prisma.$executeRaw`UPDATE users SET
      locked_until = CASE WHEN failed_logins + 1 >= ${max} THEN now() + make_interval(mins => ${minutes}::int) ELSE locked_until END,
      failed_logins = CASE WHEN failed_logins + 1 >= ${max} THEN 0 ELSE failed_logins + 1 END
      WHERE id = ${id}::uuid`;
  }
  recordSuccess(id: string) { return this.prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } }); }
  createToken(data: Prisma.RefreshTokenUncheckedCreateInput) { return this.prisma.refreshToken.create({ data }); }
  findToken(tokenHash: string) { return this.prisma.refreshToken.findUnique({ where: { tokenHash } }); }
  async claimToken(id: string) { return (await this.prisma.refreshToken.updateMany({ where: { id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() } })).count === 1; }
  revokeFamily(familyId: string) { return this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } }); }
  setPassword(id: string, passwordHash: string, mustChangePassword: boolean, by: string) {
    return this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { passwordHash, mustChangePassword, failedLogins: 0, lockedUntil: null, updatedBy: by } }),
      this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
  }
}

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { env } from '../common/env';
import { fail, type Actor, type AuthUser } from '../common/http';
import { AuditService } from '../common/audit.service';
import { AuthRepository } from './auth.repository';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
export const BCRYPT_COST = env.NODE_ENV === 'test' ? 4 : 12;
const DUMMY_HASH = bcrypt.hashSync(randomUUID(), BCRYPT_COST);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
type Origin = { ip: string | null; userAgent: string | null };

@Injectable()
export class AuthService {
  constructor(private readonly repo: AuthRepository, private readonly jwt: JwtService, private readonly audit: AuditService) {}

  async login(username: string, password: string, o: Origin) {
    const denied = new UnauthorizedException({ code: 'BAD_LOGIN', message: 'The user name or password is not correct, or the account is locked' });
    const u = await this.repo.findForLogin(username);
    // Always do one hash comparison, so timing does not reveal which users exist.
    const ok = await bcrypt.compare(password, u?.passwordHash ?? DUMMY_HASH);
    const locked = !!u?.lockedUntil && u.lockedUntil > new Date();
    if (!u || !ok || !u.passwordHash || !u.isActive || locked) {
      if (u && !ok && !locked) await this.repo.recordFailure(u.id, MAX_FAILURES, LOCK_MINUTES);
      await this.audit.log(null, 'LOGIN_FAILED', 'users', u?.id ?? null, { username: username.slice(0, 60), ip: o.ip, locked });
      throw denied;
    }
    const session = await this.issue(u.id, randomUUID(), o);
    await this.repo.recordSuccess(u.id);
    const user = (await this.loadUser(u.id))!;
    await this.audit.log({ user, ...o }, 'LOGIN', 'users', u.id);
    return { ...session, user: this.profile(user) };
  }

  async refresh(token: string | undefined, o: Origin) {
    const expired = new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Please sign in again' });
    if (!token) throw expired;
    const row = await this.repo.findToken(sha(token));
    if (!row || row.revokedAt || row.expiresAt <= new Date()) throw expired;
    // Claiming is atomic: only one request can use a token. A second use means it was copied.
    if (row.usedAt || !(await this.repo.claimToken(row.id))) {
      await this.repo.revokeFamily(row.familyId);
      await this.audit.log(null, 'REFRESH_TOKEN_REUSE', 'users', row.userId, { ip: o.ip });
      throw expired;
    }
    const user = await this.loadUser(row.userId);
    if (!user) throw expired;
    return { ...(await this.issue(row.userId, row.familyId, o)), user: this.profile(user) };
  }

  async logout(token: string | undefined) {
    const row = token ? await this.repo.findToken(sha(token)) : null;
    if (row) await this.repo.revokeFamily(row.familyId);
  }

  async changePassword(actor: Actor, current: string, next: string) {
    const u = await this.repo.findForLogin(actor.user.username);
    if (!u?.passwordHash || !(await bcrypt.compare(current, u.passwordHash))) throw fail.bad('BAD_PASSWORD', 'The current password is not correct');
    if (current === next) throw fail.bad('SAME_PASSWORD', 'Choose a different password');
    await this.setPassword(u.id, next, false, actor);
  }
  /** Replaces the password and ends every session of that user. */
  async setPassword(userId: string, password: string, mustChange: boolean, actor: Actor) {
    await this.repo.setPassword(userId, await bcrypt.hash(password, BCRYPT_COST), mustChange, actor.user.id);
    await this.audit.log(actor, 'PASSWORD_SET', 'users', userId);
  }

  async verify(accessToken: string): Promise<AuthUser | null> {
    try {
      const { sub } = await this.jwt.verifyAsync<{ sub: string }>(accessToken, { algorithms: ['HS256'], issuer: 'ppl-api' });
      // Roles are read per request, so a revoked role or a disabled account stops at once.
      return await this.loadUser(sub);
    } catch { return null; }
  }
  async loadUser(id: string): Promise<AuthUser | null> {
    const u = await this.repo.findWithPermissions(id);
    if (!u || !u.isActive || u.deletedAt) return null;
    return {
      id: u.id, username: u.username, fullName: u.fullName, mustChangePassword: u.mustChangePassword, roles: u.roles.map((r) => r.role.code),
      permissions: new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code))),
    };
  }
  profile(u: AuthUser) { return { ...u, permissions: [...u.permissions] }; }

  private async issue(userId: string, familyId: string, o: Origin) {
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshExpires = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86_400_000);
    await this.repo.createToken({ userId, familyId, tokenHash: sha(refreshToken), expiresAt: refreshExpires, ip: o.ip, userAgent: o.userAgent });
    const accessToken = await this.jwt.signAsync({}, { subject: userId, issuer: 'ppl-api', expiresIn: env.ACCESS_TOKEN_MINUTES * 60 });
    return { accessToken, refreshToken, refreshExpires };
  }
}

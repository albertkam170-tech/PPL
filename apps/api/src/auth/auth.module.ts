import { CanActivate, Controller, ExecutionContext, Get, Global, HttpCode, Injectable, Module, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { changePasswordSchema, loginSchema } from '@ppl/shared';
import type { z } from 'zod';
import { env, isDeployed } from '../common/env';
import { Actor, ALLOW_PASSWORD_CHANGE, AllowBeforePasswordChange, AuthedRequest, CurrentActor, DocBody, fail, IS_PUBLIC, PERMS, Public, ZBody } from '../common/http';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: AuthService) {}
  async canActivate(c: ExecutionContext) {
    const meta = <T>(k: string) => this.reflector.getAllAndOverride<T>(k, [c.getHandler(), c.getClass()]);
    if (meta<boolean>(IS_PUBLIC)) return true;
    const req = c.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    const user = scheme === 'Bearer' && token ? await this.auth.verify(token) : null;
    if (!user) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in' });
    if (user.mustChangePassword && !meta<boolean>(ALLOW_PASSWORD_CHANGE)) throw fail.forbidden('Change your password first');
    const need = meta<string[]>(PERMS);
    if (need?.length && !need.some((p) => user.permissions.has(p))) throw fail.forbidden();
    req.user = user;
    return true;
  }
}

const COOKIE = 'ppl_refresh';
const cookie = { httpOnly: true, secure: isDeployed, sameSite: 'strict' as const, path: '/api/v1/auth' };
const origin = (r: Request) => ({ ip: r.ip ?? null, userAgent: r.get('user-agent')?.slice(0, 300) ?? null });

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  private send(res: Response, s: Awaited<ReturnType<AuthService['login']>>) {
    res.cookie(COOKIE, s.refreshToken, { ...cookie, expires: s.refreshExpires });
    return { accessToken: s.accessToken, expiresIn: env.ACCESS_TOKEN_MINUTES * 60, user: s.user };
  }
  /** The refresh token is only ever sent as an httpOnly cookie. */
  @Public() @Post('login') @HttpCode(200) @DocBody(loginSchema) @Throttle({ default: { limit: env.LOGIN_ATTEMPTS_PER_MINUTE, ttl: 60_000 } })
  async login(@ZBody(loginSchema) b: z.output<typeof loginSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.send(res, await this.auth.login(b.username, b.password, origin(req)));
  }
  /** Exchanges the refresh cookie for a new pair. Each refresh token works once. */
  @Public() @Post('refresh') @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try { return this.send(res, await this.auth.refresh(req.cookies?.[COOKIE], origin(req))); }
    catch (e) { res.clearCookie(COOKIE, cookie); throw e; }
  }
  @Public() @Post('logout') @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, cookie);
  }
  @ApiBearerAuth() @AllowBeforePasswordChange() @Get('me')
  me(@CurrentActor() a: Actor) { return this.auth.profile(a.user); }
  @ApiBearerAuth() @AllowBeforePasswordChange() @Post('change-password') @HttpCode(204) @DocBody(changePasswordSchema)
  change(@CurrentActor() a: Actor, @ZBody(changePasswordSchema) b: z.output<typeof changePasswordSchema>) { return this.auth.changePassword(a, b.currentPassword, b.newPassword); }
}

@Global()
@Module({
  imports: [JwtModule.register({ secret: env.JWT_SECRET, signOptions: { algorithm: 'HS256' } })],
  controllers: [AuthController],
  providers: [AuthRepository, AuthService, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}

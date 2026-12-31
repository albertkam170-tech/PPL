import {
  ArgumentsHost, BadRequestException, Body, Catch, ConflictException, createParamDecorator, ExceptionFilter,
  ExecutionContext, ForbiddenException, HttpException, Logger, Param, ParseUUIDPipe, PipeTransform, Query, SetMetadata, UnprocessableEntityException,
} from '@nestjs/common';
import { applyDecorators } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Request, Response } from 'express';
import type { PermissionCode } from '@ppl/shared';

export interface AuthUser { id: string; username: string; fullName: string; mustChangePassword: boolean; roles: string[]; permissions: Set<string> }
export interface Actor { user: AuthUser; ip: string | null; userAgent: string | null }
export type AuthedRequest = Request & { user: AuthUser };

export const actorOf = (req: AuthedRequest): Actor => ({ user: req.user, ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null });
/** The signed-in user together with the request origin, for audit records. */
export const CurrentActor = createParamDecorator((_: unknown, c: ExecutionContext) => actorOf(c.switchToHttp().getRequest()));

export const IS_PUBLIC = 'public';
export const PERMS = 'perms';
export const ALLOW_PASSWORD_CHANGE = 'allowPasswordChange';
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Any one of the listed permissions is enough. */
export const Can = (...p: PermissionCode[]) => SetMetadata(PERMS, p);
export const AllowBeforePasswordChange = () => SetMetadata(ALLOW_PASSWORD_CHANGE, true);

export const zodErrors = (e: z.ZodError) => e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
export class ValidationFailed extends UnprocessableEntityException {
  constructor(errors: { path: string; message: string }[], message = 'Some fields are not valid') { super({ code: 'VALIDATION', message, errors }); }
}
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}
  transform(v: unknown): T {
    const r = this.schema.safeParse(v ?? {});
    if (!r.success) throw new ValidationFailed(zodErrors(r.error));
    return r.data;
  }
}
export const ZBody = <T>(s: z.ZodType<T>) => Body(new ZodPipe(s));
export const ZQuery = <T>(s: z.ZodType<T>) => Query(new ZodPipe(s));
export const Id = (name = 'id') => Param(name, ParseUUIDPipe);
/** Documents the body in OpenAPI from the same schema that validates it. */
export const DocBody = (s: z.ZodType) => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return applyDecorators(ApiBody({ schema: schema as never }));
};

export const fail = {
  conflict: (code: string, message: string) => new ConflictException({ code, message }),
  bad: (code: string, message: string) => new BadRequestException({ code, message }),
  forbidden: (message = 'You do not have access to this') => new ForbiddenException({ code: 'FORBIDDEN', message }),
};

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('HTTP');
  catch(e: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    if (res.headersSent) { res.end(); return; }
    let status = 500;
    let body: Record<string, unknown> = { code: 'INTERNAL', message: 'Something went wrong. Please try again.' };
    if (e instanceof HttpException) {
      status = e.getStatus();
      const r = e.getResponse();
      body = typeof r === 'string' ? { code: 'ERROR', message: r } : { code: 'ERROR', ...(r as object) };
    } else if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') { status = 409; body = { code: 'DUPLICATE', message: 'A record with the same value already exists' }; }
      else if (e.code === 'P2003' || e.code === 'P2014') { status = 409; body = { code: 'IN_USE', message: 'This record refers to, or is used by, another record' }; }
      else if (e.code === 'P2025') { status = 404; body = { code: 'NOT_FOUND', message: 'Not found' }; }
      else if (e.code === 'P2034') { status = 409; body = { code: 'RETRY', message: 'Another change happened at the same time. Please try again.' }; }
    }
    if (status >= 500) this.log.error(`${req.method} ${req.path}: ${e instanceof Error ? e.stack : String(e)}`);
    delete body.statusCode; delete body.error;
    res.status(status).json({ statusCode: status, ...body });
  }
}
export const page = <T>(items: T[], total: number, q: { page: number; pageSize: number }) => ({ items, total, page: q.page, pageSize: q.pageSize });
/** BigInt columns (file sizes) are sent as numbers; Decimal serialises itself as a string. */
(BigInt.prototype as unknown as { toJSON(): number }).toJSON = function () { return Number(this); };

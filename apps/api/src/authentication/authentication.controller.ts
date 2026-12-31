import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Caller } from '../authorization/caller.js';
import { Public, SignedIn } from '../authorization/route-access.js';
import { CurrentCaller, type RequestSource, Source } from '../http/request-context.js';
import { ZodBody } from '../http/zod-body.js';
import { AuthenticationService, type SignedInUser } from './authentication.service.js';
import { PASSWORD_MAX } from './password-policy.js';
import { PasswordResetService } from './password-reset.service.js';
import { TOKEN_PATTERN } from './random-token.js';
import { RegistrationService } from './registration.service.js';
import { clearSessionCookie, readSessionCookie, setSessionCookie } from './session-cookie.js';
import type { Browser } from './session.service.js';

const email = z.string().max(254).trim().toLowerCase().pipe(z.email());
const password = z.string().min(1).max(PASSWORD_MAX); // strength is judged by the password policy

const emailBody = z.strictObject({ email });
const emailLinkBody = z.strictObject({
  token: z.string().regex(TOKEN_PATTERN),
  password,
});
const signInBody = z.strictObject({ email, password });

const browserOf = (req: Request): Browser => ({
  userAgent: req.get('user-agent') ?? null,
  previousToken: readSessionCookie(req),
});

@Controller('auth')
export class AuthenticationController {
  constructor(
    private readonly authentication: AuthenticationService,
    private readonly registration: RegistrationService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /** The same answer whether or not the account exists. */
  @Public()
  @Post('register')
  @HttpCode(202)
  async register(
    @ZodBody(emailBody) body: z.infer<typeof emailBody>,
    @Source() source: RequestSource,
  ): Promise<{ status: 'email_sent' }> {
    await this.registration.request(body.email, source);
    return { status: 'email_sent' };
  }

  @Public()
  @Post('complete-registration')
  @HttpCode(200)
  async completeRegistration(
    @ZodBody(emailLinkBody) body: z.infer<typeof emailLinkBody>,
    @Source() source: RequestSource,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: SignedInUser }> {
    const { token, user } = await this.registration.complete(body, browserOf(req), source);
    setSessionCookie(res, token);
    return { user };
  }

  @Public()
  @Post('sign-in')
  @HttpCode(200)
  async signIn(
    @ZodBody(signInBody) body: z.infer<typeof signInBody>,
    @Source() source: RequestSource,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: SignedInUser }> {
    const { token, user } = await this.authentication.signIn(body, browserOf(req), source);
    setSessionCookie(res, token);
    return { user };
  }

  /** The same answer whether or not the account exists. */
  @Public()
  @Post('request-password-reset')
  @HttpCode(202)
  async requestPasswordReset(
    @ZodBody(emailBody) body: z.infer<typeof emailBody>,
    @Source() source: RequestSource,
  ): Promise<{ status: 'email_sent' }> {
    await this.passwordReset.request(body.email, source);
    return { status: 'email_sent' };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(
    @ZodBody(emailLinkBody) body: z.infer<typeof emailLinkBody>,
    @Source() source: RequestSource,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.passwordReset.complete(body, source);
    clearSessionCookie(res);
  }

  /** Public, so an expired session can still clear its cookie. */
  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut(
    @Source() source: RequestSource,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = readSessionCookie(req);
    if (token) await this.authentication.signOut(token, source);
    clearSessionCookie(res);
  }

  @SignedIn()
  @Get('session')
  async session(
    @CurrentCaller() { principal }: Caller,
  ): Promise<{ user: SignedInUser; activeTenantId: string | null }> {
    return {
      user: await this.authentication.currentUser(principal),
      activeTenantId: principal.activeTenantId,
    };
  }
}

import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Caller } from '../authorization/caller.js';
import { Public, SignedIn } from '../authorization/route-access.js';
import { CurrentCaller, type RequestSource, Source } from '../http/request-context.js';
import { ZodBody } from '../http/zod-body.js';
import { AuthenticationService, type SignedInUser } from './authentication.service.js';
import { clearSessionCookie, readSessionCookie, setSessionCookie } from './session-cookie.js';
import { TooManyAttemptsException } from './sign-in-limiter.js';

const signInBody = z.strictObject({
  email: z.string().max(254).trim().toLowerCase().pipe(z.email()),
  // The upper limit bounds hashing work. Rules for new passwords belong to registration.
  password: z.string().min(1).max(256),
});

@Controller('auth')
export class AuthenticationController {
  constructor(private readonly authentication: AuthenticationService) {}

  @Public()
  @Post('sign-in')
  @HttpCode(200)
  async signIn(
    @ZodBody(signInBody) body: z.infer<typeof signInBody>,
    @Source() source: RequestSource,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: SignedInUser }> {
    try {
      const { token, user } = await this.authentication.signIn(
        {
          ...body,
          userAgent: req.get('user-agent') ?? null,
          previousToken: readSessionCookie(req),
        },
        source,
      );
      setSessionCookie(res, token);
      return { user };
    } catch (error) {
      if (error instanceof TooManyAttemptsException) {
        res.setHeader('Retry-After', error.retryAfterSeconds);
      }
      throw error;
    }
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

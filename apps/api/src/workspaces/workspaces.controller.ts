import { Controller, Get, HttpCode, NotFoundException, Post } from '@nestjs/common';
import { z } from 'zod';
import type { Caller } from '../authorization/caller.js';
import { SignedIn } from '../authorization/route-access.js';
import { SessionService } from '../authentication/session.service.js';
import { type Workspace, WorkspaceDirectory } from '../database/workspace-directory.js';
import { CurrentCaller } from '../http/request-context.js';
import { ZodBody } from '../http/zod-body.js';

/** Letters of any script are welcome; control characters are not. */
const name = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^\P{Cc}*$/u);
const createBody = z.strictObject({ name, displayName: name });
const selectBody = z.strictObject({ id: z.uuid() });

@SignedIn()
@Controller('workspaces')
export class WorkspacesController {
  constructor(
    private readonly directory: WorkspaceDirectory,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  async list(@CurrentCaller() caller: Caller): Promise<{ workspaces: Workspace[] }> {
    return { workspaces: await this.directory.list(caller) };
  }

  /** Creates the workspace and selects it. If only selecting fails, it is still in the list. */
  @Post()
  async create(
    @CurrentCaller() caller: Caller,
    @ZodBody(createBody) body: z.infer<typeof createBody>,
  ): Promise<{ workspace: Workspace }> {
    const workspace = await this.directory.createSolo(caller, body);
    await this.sessions.selectWorkspace(caller.principal.sessionId, workspace.id);
    return { workspace };
  }

  /** Only a preference: TenantDatabase checks the membership again on every use. */
  @Post('select')
  @HttpCode(204)
  async select(
    @CurrentCaller() caller: Caller,
    @ZodBody(selectBody) { id }: z.infer<typeof selectBody>,
  ): Promise<void> {
    const workspaces = await this.directory.list(caller);
    if (!workspaces.some((workspace) => workspace.id === id)) throw new NotFoundException();
    await this.sessions.selectWorkspace(caller.principal.sessionId, id);
  }
}

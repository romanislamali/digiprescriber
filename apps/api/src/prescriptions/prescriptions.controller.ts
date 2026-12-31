import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import { SignedIn } from '../authorization/route-access.js';
import { CurrentCaller } from '../http/request-context.js';
import { ZodBody } from '../http/zod-body.js';
import {
  type DiscardDraft,
  discardDraftBody,
  type SaveDraft,
  saveDraftBody,
  type StartDraft,
  startDraftBody,
} from './draft-input.js';
import { type Draft, type DraftListEntry, PrescriptionsService } from './prescriptions.service.js';

@SignedIn()
@Controller()
export class PrescriptionsController {
  constructor(private readonly prescriptions: PrescriptionsService) {}

  @Post('consultations')
  async start(
    @CurrentCaller() caller: Caller,
    @ZodBody(startDraftBody) body: StartDraft,
  ): Promise<{ prescriptionId: string }> {
    return { prescriptionId: await this.prescriptions.start(caller, body) };
  }

  @Get('patients/:id/prescriptions')
  async list(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) patientId: string,
  ): Promise<{ prescriptions: DraftListEntry[] }> {
    return { prescriptions: await this.prescriptions.listForPatient(caller, patientId) };
  }

  @Get('prescriptions/:id')
  async read(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ prescription: Draft }> {
    return { prescription: await this.prescriptions.read(caller, id) };
  }

  @Put('prescriptions/:id')
  async save(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @ZodBody(saveDraftBody) body: SaveDraft,
  ): Promise<{ version: number }> {
    return { version: await this.prescriptions.save(caller, id, body) };
  }

  @Post('prescriptions/:id/discard')
  @HttpCode(204)
  discard(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @ZodBody(discardDraftBody) body: DiscardDraft,
  ): Promise<void> {
    return this.prescriptions.discard(caller, id, body);
  }
}

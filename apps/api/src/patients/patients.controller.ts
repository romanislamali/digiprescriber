import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import { SignedIn } from '../authorization/route-access.js';
import { CurrentCaller } from '../http/request-context.js';
import { ZodBody } from '../http/zod-body.js';
import {
  type CreatePatient,
  createPatientBody,
  type SearchPatients,
  searchPatientsBody,
  type UpdatePatient,
  updatePatientBody,
} from './patient-input.js';
import { type Patient, PatientsService } from './patients.service.js';

@SignedIn()
@Controller('patients')
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Post('search')
  @HttpCode(200)
  search(
    @CurrentCaller() caller: Caller,
    @ZodBody(searchPatientsBody) body: SearchPatients,
  ): Promise<{ patients: Patient[]; hasMore: boolean }> {
    return this.patients.search(caller, body);
  }

  @Post()
  async create(
    @CurrentCaller() caller: Caller,
    @ZodBody(createPatientBody) body: CreatePatient,
  ): Promise<{ patient: Patient }> {
    return { patient: await this.patients.create(caller, body) };
  }

  @Get(':id')
  async read(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ patient: Patient }> {
    return { patient: await this.patients.read(caller, id) };
  }

  @Put(':id')
  async update(
    @CurrentCaller() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @ZodBody(updatePatientBody) body: UpdatePatient,
  ): Promise<{ patient: Patient }> {
    return { patient: await this.patients.update(caller, id, body) };
  }
}

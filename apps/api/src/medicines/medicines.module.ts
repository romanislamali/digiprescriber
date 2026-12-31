import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MedicinesController } from './medicines.controller.js';

@Module({ imports: [DatabaseModule], controllers: [MedicinesController] })
export class MedicinesModule {}

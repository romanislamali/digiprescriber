import { Controller, HttpCode, Post } from '@nestjs/common';
import { SignedIn } from '../authorization/route-access.js';
import {
  CatalogueDatabase,
  type CatalogueEntry,
  type CatalogueList,
} from '../database/catalogue-database.js';
import { ZodBody } from '../http/zod-body.js';
import { type SearchMedicines, searchMedicinesBody, searchWords } from './medicine-search.js';

const RESULTS_SHOWN = 20;

@SignedIn()
@Controller('medicines')
export class MedicinesController {
  constructor(private readonly catalogue: CatalogueDatabase) {}

  @Post('search')
  @HttpCode(200)
  async search(
    @ZodBody(searchMedicinesBody) { query }: SearchMedicines,
  ): Promise<{ medicines: CatalogueEntry[]; hasMore: boolean; list: CatalogueList | null }> {
    const words = searchWords(query);
    const [found, list] = await Promise.all([
      words.length > 0 ? this.catalogue.search(words, RESULTS_SHOWN + 1) : [],
      this.catalogue.currentList(),
    ]);
    return {
      medicines: found.slice(0, RESULTS_SHOWN),
      hasMore: found.length > RESULTS_SHOWN,
      list,
    };
  }
}

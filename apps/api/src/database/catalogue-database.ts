import { Injectable } from '@nestjs/common';
import { AppPrismaClient } from './prisma-clients.js';

export interface CatalogueEntry {
  id: string;
  name: string;
  genericName: string;
  strength: string;
  form: string;
  company: string;
}
export interface CatalogueList {
  credit: string;
  fetchedAt: Date;
  /** Whether a qualified person has checked this list. */
  reviewed: boolean;
}

/**
 * The only way to the shared medicine catalogue. It holds no tenant data, so it needs no tenant and
 * records no audit event. The API login can only read it.
 */
@Injectable()
export class CatalogueDatabase {
  constructor(private readonly client: AppPrismaClient) {}

  /**
   * Products in which every word starts a word of the name, generic, strength or form. `words` may
   * hold only a-z, 0-9 and dots. Exact names come first: "napa" must not list Napache above Napa.
   */
  search(words: readonly string[], limit: number): Promise<CatalogueEntry[]> {
    const [first = ''] = words;
    const patterns = words.map((word) => `% ${word}%`);
    // "napa 500" may be the name "Napa" with a strength, or a product called "Napa 500".
    const names = words.map((_, index) => words.slice(0, index + 1).join(' '));
    return this.client.$queryRaw<CatalogueEntry[]>`
      SELECT id, trade_name AS "name", generic_name AS "genericName", strength, form, company
      FROM catalogue.medicines
      WHERE hidden_reason IS NULL AND search_text LIKE ALL (${patterns})
      ORDER BY lower(trade_name) = ANY (${names}) DESC,
               search_text LIKE ${` ${first} %`} DESC,
               search_text LIKE ${` ${first}%`} DESC,
               lower(trade_name), form, strength, company, id
      LIMIT ${limit}`;
  }

  /** Where the current list comes from, or `null` before the first import. */
  async currentList(): Promise<CatalogueList | null> {
    const list = await this.client.medicineImport.findFirst({
      orderBy: { importedAt: 'desc' },
      select: { credit: true, fetchedAt: true, reviewedAt: true },
    });
    return (
      list && {
        credit: list.credit,
        fetchedAt: list.fetchedAt,
        reviewed: list.reviewedAt !== null,
      }
    );
  }
}

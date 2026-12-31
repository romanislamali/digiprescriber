import { type ComponentProps, type KeyboardEvent, useState } from 'react';
import { useI18n } from '../../i18n/i18n';
import { useSettled } from '../../lib/use-settled';
import { type CatalogueEntry, useMedicineSearch } from './medicines';

const TYPING_PAUSE_MS = 200;
/** The catalogue is in English, and one character finds too much. */
const isSearchable = (text: string) => (text.match(/[a-z0-9\u09e6-\u09ef]/gi) ?? []).length >= 2;

/**
 * The name field, with products from the catalogue below it. Nothing is chosen in advance, so Enter
 * keeps what was typed unless the arrow keys have moved to a product.
 */
export function MedicineSearch({
  input,
  onType,
  onPick,
}: {
  input: ComponentProps<'input'> & {
    id: string;
    value: string;
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  };
  onType: (value: string) => void;
  onPick: (medicine: CatalogueEntry) => void;
}) {
  const { t, number, date } = useI18n();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const text = input.value.trim();
  const settled = useSettled(text, TYPING_PAUSE_MS);
  const searchable = isSearchable(text);
  const { data, isError } = useMedicineSearch(settled, open && searchable && settled === text);
  // Never the products of an earlier text: picking one of those would be a mistake.
  const result = settled === text ? data : undefined;
  const medicines = (open && searchable && result?.medicines) || [];
  const listId = `${input.id}-products`;
  const optionId = (index: number) => `${listId}-${index}`;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (medicine: CatalogueEntry) => {
    close();
    onPick(medicine);
  };
  const move = (index: number) => {
    setActive(index);
    document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const last = medicines.length - 1;
    const chosen = medicines[active];
    if (event.key === 'ArrowDown' && last >= 0) {
      event.preventDefault();
      move(active < last ? active + 1 : 0);
    } else if (event.key === 'ArrowUp' && last >= 0) {
      event.preventDefault();
      move(active > 0 ? active - 1 : last);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      pick(chosen);
    } else {
      if (event.key === 'Enter') close();
      input.onKeyDown(event);
    }
  };

  const texts = t.prescriptions.search;
  const message = !searchable
    ? texts.typeEnglish
    : isError
      ? texts.unavailable
      : !result
        ? texts.searching
        : medicines.length === 0
          ? texts.nothing
          : result.hasMore
            ? texts.more
            : texts.found(number(medicines.length));

  return (
    <div className="relative">
      <input
        {...input}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={medicines.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 && medicines[active] ? optionId(active) : undefined}
        onChange={(event) => {
          setOpen(true);
          setActive(-1);
          onType(event.target.value);
        }}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      {open && text && (
        <div
          // Keeps the focus in the field while a product is clicked or the list is scrolled.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute top-full right-0 left-0 z-20 mt-1 overflow-hidden rounded-lg border border-slate-300 bg-white shadow-lg sm:min-w-96"
        >
          <p role="status" className="px-3 py-2 text-xs text-slate-600">
            {message}
          </p>
          <ul
            id={listId}
            role="listbox"
            aria-label={texts.label}
            className="max-h-72 divide-y divide-slate-100 overflow-y-auto"
          >
            {medicines.map((medicine, index) => (
              <li
                key={medicine.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                lang="en"
                onClick={() => pick(medicine)}
                className="cursor-pointer px-3 py-2 hover:bg-slate-50 aria-selected:bg-teal-50 aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-teal-700"
              >
                <span className="block wrap-anywhere text-slate-900">
                  <strong>{medicine.name}</strong> {medicine.strength} · {medicine.form}
                </span>
                <span className="block text-xs wrap-anywhere text-slate-600">
                  {medicine.genericName} · {medicine.company}
                </span>
              </li>
            ))}
          </ul>
          {medicines.length > 0 && result?.list && (
            <p className="border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
              {!result.list.reviewed && (
                <strong className="block text-amber-900">{texts.notReviewed}</strong>
              )}
              {texts.source(date(result.list.fetchedAt))}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

import { type KeyboardEvent, useId, useState } from 'react';
import { Button } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import type { CatalogueEntry } from './medicines';
import { MedicineSearch } from './MedicineSearch';
import { type Medicine, MEDICINE_FIELDS, type MedicineField } from './prescriptions';

const MAX_MEDICINES = 50;
const COMMON: MedicineField[] = [
  'name',
  'form',
  'strength',
  'genericName',
  'frequency',
  'duration',
  'instructions',
];
const MORE = MEDICINE_FIELDS.filter((field) => !COMMON.includes(field));
const WIDTHS: Partial<Record<MedicineField, string>> = {
  name: 'col-span-2',
  genericName: 'col-span-2',
  instructions: 'col-span-2 sm:col-span-4',
};
const maxLength = (field: MedicineField) =>
  field === 'instructions' || field === 'notes' ? 500 : 200;

const emptyMedicine = (): Medicine => ({
  ...(Object.fromEntries(MEDICINE_FIELDS.map((field) => [field, ''])) as Record<
    MedicineField,
    string
  >),
  catalogueId: null,
});

/** Never leaves the details of one product next to the name of another. */
function edit(medicine: Medicine, field: MedicineField, value: string): Partial<Medicine> {
  if (!medicine.catalogueId) return { [field]: value };
  if (field === 'name')
    return { name: value, genericName: '', form: '', strength: '', catalogueId: null };
  const describesProduct = ['genericName', 'form', 'strength'].includes(field);
  return { [field]: value, ...(describesProduct && { catalogueId: null }) };
}

let lastKey = 0;
const newKey = () => ++lastKey;

export function MedicineList({
  medicines,
  onChange,
}: {
  medicines: Medicine[];
  onChange: (medicines: Medicine[]) => void;
}) {
  const { t, number } = useI18n();
  // Rows have no ID of their own, but React needs one to keep focus on the right row.
  const [keys, setKeys] = useState(() => medicines.map(newKey));
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{ medicine: Medicine; index: number } | null>(null);
  const full = medicines.length >= MAX_MEDICINES;

  const insert = (index: number, medicine: Medicine) => {
    if (full) return;
    const key = newKey();
    setKeys(keys.toSpliced(index, 0, key));
    setFocusKey(key);
    setRemoved(null);
    onChange(medicines.toSpliced(index, 0, medicine));
  };
  const remove = (index: number) => {
    const medicine = medicines[index];
    if (!medicine) return;
    setKeys(keys.toSpliced(index, 1));
    setRemoved(Object.values(medicine).some(Boolean) ? { medicine, index } : null);
    onChange(medicines.toSpliced(index, 1));
  };
  const swap = <T,>(list: T[], i: number): T[] => [
    ...list.slice(0, i),
    ...list.slice(i, i + 2).reverse(),
    ...list.slice(i + 2),
  ];
  const moveUp = (index: number) => {
    setKeys(swap(keys, index - 1));
    onChange(swap(medicines, index - 1));
  };

  return (
    <section aria-labelledby="medicines">
      <h2 id="medicines" className="font-serif text-3xl font-bold text-teal-800">
        <span aria-hidden="true">℞</span>
        <span className="sr-only">{t.prescriptions.medicines}</span>
      </h2>
      <ol className="mt-3 space-y-3">
        {medicines.map((medicine, index) => (
          <MedicineRow
            key={keys[index]}
            medicine={medicine}
            position={number(index + 1)}
            autoFocus={keys[index] === focusKey}
            onChange={(change) => onChange(medicines.with(index, { ...medicine, ...change }))}
            onEnter={() => insert(index + 1, emptyMedicine())}
            onMoveUp={index > 0 ? () => moveUp(index) : undefined}
            onMoveDown={index < medicines.length - 1 ? () => moveUp(index + 1) : undefined}
            onRemove={() => remove(index)}
          />
        ))}
      </ol>
      {removed && (
        <p
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-1 text-sm"
        >
          <span className="wrap-anywhere">
            {t.prescriptions.removed(removed.medicine.name || t.prescriptions.medicine)}
          </span>
          <button
            type="button"
            className={`${smallButton} text-teal-800`}
            onClick={() => insert(removed.index, removed.medicine)}
          >
            {t.prescriptions.undo}
          </button>
        </p>
      )}
      <Button
        variant="secondary"
        className="mt-3"
        disabled={full}
        onClick={() => insert(medicines.length, emptyMedicine())}
      >
        {t.prescriptions.addMedicine}
      </Button>
    </section>
  );
}

const smallButton =
  'min-h-9 rounded-lg px-2 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-teal-700 disabled:text-slate-400 disabled:no-underline';

function MedicineRow({
  medicine,
  position,
  autoFocus,
  onChange,
  onEnter,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  medicine: Medicine;
  position: string;
  autoFocus: boolean;
  onChange: (change: Partial<Medicine>) => void;
  onEnter: () => void;
  onMoveUp: (() => void) | undefined;
  onMoveDown: (() => void) | undefined;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [showMore, setShowMore] = useState(() => MORE.some((field) => medicine[field]));
  const title = `${t.prescriptions.medicine} ${position}`;

  // Bangla keyboards use Enter to finish a word; only a plain Enter adds a line.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onEnter();
  };
  const pick = ({ id: catalogueId, name, genericName, form, strength }: CatalogueEntry) => {
    onChange({ name, genericName, form, strength, catalogueId });
    document.getElementById(`${id}-frequency`)?.focus(); // the next thing to write
  };
  const field = (name: MedicineField) => {
    const input = {
      id: `${id}-${name}`,
      autoComplete: 'off',
      autoFocus: name === 'name' && autoFocus,
      maxLength: maxLength(name),
      value: medicine[name],
      onKeyDown,
      className:
        'mt-1 block min-h-10 w-full rounded-md border border-slate-400 bg-white px-2 py-1.5 text-slate-900 focus:border-teal-700 focus:outline-2 focus:outline-teal-700',
    };
    const change = (value: string) => onChange(edit(medicine, name, value));
    return (
      <div key={name} className={WIDTHS[name]}>
        <label htmlFor={input.id} className="block text-xs font-medium text-slate-700">
          {t.prescriptions.medicineFields[name]}
        </label>
        {name === 'name' ? (
          <MedicineSearch input={input} onType={change} onPick={pick} />
        ) : (
          <input {...input} onChange={(event) => change(event.target.value)} />
        )}
      </div>
    );
  };

  return (
    <li>
      <fieldset className="rounded-lg border border-slate-200 bg-slate-50 p-3">
        <legend className="sr-only">{title}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COMMON.map(field)}
          {showMore && MORE.map(field)}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span aria-hidden="true" className="mr-1 text-sm font-semibold text-slate-600">
            {position}.
          </span>
          <button
            type="button"
            className={`${smallButton} text-teal-800`}
            aria-expanded={showMore}
            onClick={() => setShowMore(!showMore)}
          >
            {showMore ? t.prescriptions.fewerFields : t.prescriptions.moreFields}
          </button>
          <button
            type="button"
            className={`${smallButton} text-teal-800`}
            aria-label={`${title}: ${t.prescriptions.moveUp}`}
            disabled={!onMoveUp}
            onClick={onMoveUp}
          >
            ↑
          </button>
          <button
            type="button"
            className={`${smallButton} text-teal-800`}
            aria-label={`${title}: ${t.prescriptions.moveDown}`}
            disabled={!onMoveDown}
            onClick={onMoveDown}
          >
            ↓
          </button>
          <button
            type="button"
            className={`${smallButton} ml-auto text-red-700`}
            aria-label={`${title}: ${t.prescriptions.remove}`}
            onClick={onRemove}
          >
            {t.prescriptions.remove}
          </button>
        </div>
      </fieldset>
    </li>
  );
}

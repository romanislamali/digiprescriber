export interface Age {
  years: number;
  months: number;
}

/** Completed years and months. `birthDate` is "YYYY-MM-DD". */
export function ageOn(birthDate: string, today: Date): Age {
  const [year = 0, month = 0, day = 0] = birthDate.split('-').map(Number);
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const notYet = today.getDate() < Math.min(day, lastDay) ? 1 : 0;
  const total = (today.getFullYear() - year) * 12 + (today.getMonth() + 1 - month) - notYet;
  return { years: Math.max(0, Math.floor(total / 12)), months: Math.max(0, total) % 12 };
}

/** Months matter for small children only. */
export const showMonths = ({ years }: Age) => years < 5;

// Normalize standalone Chinese calendar dates extracted from browser pages.
export function normalizeBrowserDate(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/, (_, year, month, day) =>
    [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-'));
}

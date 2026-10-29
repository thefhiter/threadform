export const UNITS = {
  mm: { k: 1, label: 'mm', dp: 0 },
  cm: { k: 10, label: 'cm', dp: 1 },
  in: { k: 25.4, label: 'in', dp: 2 },
};

/** Format millimetres in a display unit. */
export function fmt(mm, unit = 'cm', withUnit = true) {
  const u = UNITS[unit] || UNITS.cm;
  const v = mm / u.k;
  const s = v.toFixed(u.dp);
  return withUnit ? `${s} ${u.label}` : s;
}

export const toUnit = (mm, unit) => +(mm / (UNITS[unit] || UNITS.cm).k).toFixed((UNITS[unit] || UNITS.cm).dp + 1);
export const fromUnit = (v, unit) => v * (UNITS[unit] || UNITS.cm).k;

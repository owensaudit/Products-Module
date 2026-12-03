const UNSCHEDULED = Number.POSITIVE_INFINITY;

export function appointmentSortValue(appointment) {
  const match = String(appointment || "").match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])\.?\s*M\.?/i);
  if (!match) return UNSCHEDULED;
  let year = match[3] ? Number(match[3]) : 2026;
  if (year < 100) year += 2000;
  const month = Number(match[1]);
  const day = Number(match[2]);
  let hour = Number(match[4]);
  const minute = Number(match[5]);
  const meridiem = match[6].toUpperCase();
  if (meridiem === "P" && hour < 12) hour += 12;
  if (meridiem === "A" && hour === 12) hour = 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return UNSCHEDULED;
  return Date.UTC(year, month - 1, day, hour, minute);
}

export function compareAppointments(left, right) {
  const a = appointmentSortValue(left);
  const b = appointmentSortValue(right);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function appointmentSortKey(appointment) {
  const match = String(appointment || "").match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return "9999-99-99T99:99";
  let year = match[3] ? Number(match[3]) : 2026;
  if (year < 100) year += 2000;
  let hour = Number(match[4]);
  if (match[6].toUpperCase() === "PM" && hour < 12) hour += 12;
  if (match[6].toUpperCase() === "AM" && hour === 12) hour = 0;
  const date = `${year}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  const time = `${String(hour).padStart(2, "0")}:${match[5]}`;
  return `${date}T${time}`;
}

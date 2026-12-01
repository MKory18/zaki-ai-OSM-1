/**
 * THE EMPLOYEE'S DISPLAY NAME — one reader for the door and the screen.
 *
 * Trimmed, inner whitespace collapsed to one space, 2–60 characters counted as code points (so an emoji or a
 * character outside the BMP counts once, not twice). Nothing else is judged: the name is a display field.
 */
export const EMPLOYEE_NAME_MIN = 2;
export const EMPLOYEE_NAME_MAX = 60;
export const EMPLOYEE_NAME_REFUSAL = `الاسم لازم يكون بين ${EMPLOYEE_NAME_MIN} و${EMPLOYEE_NAME_MAX} حرف`;

export type EmployeeNameResult = { ok: true; name: string } | { ok: false; error: string };

export function readEmployeeName(raw: unknown): EmployeeNameResult {
  if (typeof raw !== 'string') return { ok: false, error: EMPLOYEE_NAME_REFUSAL };
  const name = raw.replace(/\s+/gu, ' ').trim();
  const length = Array.from(name).length;
  if (length < EMPLOYEE_NAME_MIN || length > EMPLOYEE_NAME_MAX) return { ok: false, error: EMPLOYEE_NAME_REFUSAL };
  return { ok: true, name };
}

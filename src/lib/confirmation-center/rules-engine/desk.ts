import type { Prisma } from '@prisma/client';
import type { db } from '../../db';
import { zonedParts, zonedTimeToInstant, type BusinessCalendar } from '../../business-calendar';
import { shiftCalendar } from '../../employee-shift';
import { hhmmToMinutes } from '../../work-hours';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * WHAT THE CONFLICT ENGINE (RE1c) NEEDS ABOUT THE DESK AND `readDeskBase` IGNORES (RE1b; INERT: nothing reads it yet): each girl's working window, her REST DAYS,
 * her job roles and today's shift lines, whether her account is switched off, and whether she has checked in or out today. Read only.
 *
 * Two halves: `readEngineDesk` asks the injected database (the same injected-client pattern the other readers use — this file imports none); `mapEngineDesk` is pure and
 * does the thinking. Ids and times only: no name, no phone, no customer.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface EngineDeskCountry {
  timezone: string;
  workHoursStart: string;
  workHoursEnd: string;
  weekendDays?: readonly number[] | null;
}

export interface UserRow {
  id: string;
  status: string;
  shiftStart: string | null;
  shiftEnd: string | null;
  restDays: string | null;
}
export interface MemberRow {
  userId: string;
  jobRoleId: string;
}
export interface ShiftRow {
  userId: string;
  jobRoleId: string;
  weekday: number;
  hoursFrom: string;
  hoursTo: string;
}
export interface MarkRow {
  userId: string;
  kind: string;
  at: Date;
}

/** The injected database client — the real one or a transaction, as `turn-seats.ts` takes it; tests pass a stand-in with the same four reads. */
export type EngineDeskDb = Prisma.TransactionClient | typeof db;

export interface EngineDeskContext {
  companyId: string;
  storeId: string;
  /** Who sits at the desk — `readDeskBase` names them. */
  userIds: readonly string[];
  country: EngineDeskCountry;
  /** The instant «today» is read at — a parameter, never a clock. */
  now: Date;
}

export interface DeskShiftLine {
  jobRoleId: string;
  /** Minutes of the day; `from` after `to` runs through midnight. */
  from: number;
  to: number;
}

export interface EngineDeskAgent {
  id: string;
  /** Her own hours if she has them, else the country's; minutes of the day. */
  workFrom: number;
  workTo: number;
  /** Her own rest days if she has them, else the country's weekend. 0 = Sunday. */
  restDays: number[];
  restToday: boolean;
  /** The account is not `ACTIVE` (pending, suspended or disabled): she cannot pull. */
  disabled: boolean;
  jobRoleIds: string[];
  shiftsToday: DeskShiftLine[];
  attendance: { checkedIn: boolean; checkedOut: boolean; firstInAtMs: number | null; lastOutAtMs: number | null };
}

export interface EngineDeskRows {
  users: readonly UserRow[];
  members: readonly MemberRow[];
  shifts: readonly ShiftRow[];
  marks: readonly MarkRow[];
}

const group = <T extends { userId: string }>(rows: readonly T[]): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), r]);
  return out;
};

/** PURE: rows in, per-agent facts out, in the order of `userIds`. A person with no user row is read as disabled — nothing is guessed in her favour. */
export function mapEngineDesk(userIds: readonly string[], rows: EngineDeskRows, country: EngineDeskCountry, weekday: number): EngineDeskAgent[] {
  const users = new Map(rows.users.map((u) => [u.id, u]));
  const members = group(rows.members);
  const shifts = group(rows.shifts);
  const marks = group(rows.marks);
  const calendar: BusinessCalendar = { workHoursStart: country.workHoursStart, workHoursEnd: country.workHoursEnd, weekendDays: [...(country.weekendDays ?? [])], timezone: country.timezone };
  return userIds.map((id) => {
    const user = users.get(id) ?? null;
    const own = shiftCalendar(user, calendar);
    const mine = marks.get(id) ?? [];
    const ins = mine.filter((m) => m.kind === 'CHECK_IN').map((m) => m.at.getTime());
    const outs = mine.filter((m) => m.kind === 'CHECK_OUT').map((m) => m.at.getTime());
    return {
      id,
      workFrom: hhmmToMinutes(own.workHoursStart) ?? 0,
      workTo: hhmmToMinutes(own.workHoursEnd) ?? 0,
      restDays: [...own.weekendDays].sort((a, b) => a - b),
      restToday: own.weekendDays.includes(weekday),
      disabled: !user || user.status !== 'ACTIVE',
      jobRoleIds: [...new Set((members.get(id) ?? []).map((m) => m.jobRoleId))].sort(),
      shiftsToday: (shifts.get(id) ?? [])
        .filter((s) => s.weekday === weekday)
        .map((s) => ({ jobRoleId: s.jobRoleId, from: hhmmToMinutes(s.hoursFrom) ?? 0, to: hhmmToMinutes(s.hoursTo) ?? 0 }))
        .sort((a, b) => a.from - b.from || a.jobRoleId.localeCompare(b.jobRoleId)),
      attendance: { checkedIn: ins.length > 0, checkedOut: outs.length > 0, firstInAtMs: ins.length ? Math.min(...ins) : null, lastOutAtMs: outs.length ? Math.max(...outs) : null },
    };
  });
}

/** Reads the four tables for today in the store's timezone and hands the rows to `mapEngineDesk`. This company's and this store's only. */
export async function readEngineDesk(db: EngineDeskDb, ctx: EngineDeskContext): Promise<EngineDeskAgent[]> {
  const ids = [...new Set(ctx.userIds)];
  if (ids.length === 0) return [];
  const today = zonedParts(ctx.now, ctx.country.timezone);
  const startOfDay = zonedTimeToInstant(ctx.country.timezone, today.year, today.month, today.day, 0, 0);
  const endOfDay = new Date(startOfDay.getTime() + 86_400_000);
  const store = { storeId: ctx.storeId, isActive: true };
  const [users, members, shifts, marks] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids }, companyId: ctx.companyId }, select: { id: true, status: true, shiftStart: true, shiftEnd: true, restDays: true } }),
    db.confirmationJobRoleMember.findMany({ where: { companyId: ctx.companyId, userId: { in: ids }, jobRole: store }, select: { userId: true, jobRoleId: true } }),
    db.confirmationShift.findMany({
      where: { companyId: ctx.companyId, userId: { in: ids }, weekday: today.weekday, jobRole: store },
      select: { userId: true, jobRoleId: true, weekday: true, hoursFrom: true, hoursTo: true },
    }),
    db.attendanceMark.findMany({
      where: { companyId: ctx.companyId, userId: { in: ids }, kind: { in: ['CHECK_IN', 'CHECK_OUT'] }, at: { gte: startOfDay, lt: endOfDay } },
      select: { userId: true, kind: true, at: true },
      orderBy: { at: 'asc' },
    }),
  ]);
  return mapEngineDesk(ids, { users, members, shifts, marks }, ctx.country, today.weekday);
}

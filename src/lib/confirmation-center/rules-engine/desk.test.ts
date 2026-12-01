import { describe, expect, it, vi } from 'vitest';
import { mapEngineDesk, readEngineDesk, type EngineDeskDb, type EngineDeskRows } from './desk';

const country = { timezone: 'Asia/Damascus', workHoursStart: '10:00', workHoursEnd: '18:00', weekendDays: [5] };
const user = (id: string, over: Partial<EngineDeskRows['users'][number]> = {}) => ({ id, status: 'ACTIVE', shiftStart: null, shiftEnd: null, restDays: null, ...over });
const rows = (over: Partial<EngineDeskRows> = {}): EngineDeskRows => ({ users: [], members: [], shifts: [], marks: [], ...over });
const TUESDAY = 2;

describe('mapEngineDesk — the pure half', () => {
  it('her own hours if she has them, field by field, else the country’s', () => {
    const [a, b, c] = mapEngineDesk(['a', 'b', 'c'], rows({ users: [user('a', { shiftStart: '12:00' }), user('b'), user('c', { shiftStart: '14:00', shiftEnd: '13:00' })] }), country, TUESDAY);
    expect([a.workFrom, a.workTo]).toEqual([720, 1080]);
    expect([b.workFrom, b.workTo]).toEqual([600, 1080]);
    expect([c.workFrom, c.workTo]).toEqual([600, 1080]); // an inverted shift is ignored, as `shiftCalendar` does
  });
  it('rest days: hers if she has them, else the country’s weekend — and whether today is one', () => {
    const [own, blank, country_, friday] = mapEngineDesk(
      ['own', 'blank', 'country', 'fri'],
      rows({ users: [user('own', { restDays: '2,0' }), user('blank', { restDays: '' }), user('country'), user('fri')] }),
      country,
      TUESDAY
    );
    expect([own.restDays, own.restToday]).toEqual([[0, 2], true]);
    expect(blank.restDays).toEqual([5]); // a blank value is «the country’s», as `parseRestDays` reads it
    expect([country_.restDays, country_.restToday]).toEqual([[5], false]);
    expect(mapEngineDesk(['fri'], rows({ users: [user('fri')] }), country, 5)[0].restToday).toBe(true);
    expect(friday.restToday).toBe(false);
  });
  it('a switched-off account is flagged; so is a person with no user row — nothing is guessed in her favour', () => {
    const out = mapEngineDesk(['on', 'off', 'wait', 'ghost'], rows({ users: [user('on'), user('off', { status: 'DISABLED' }), user('wait', { status: 'SUSPENDED' })] }), country, TUESDAY);
    expect(out.map((a) => a.disabled)).toEqual([false, true, true, true]);
  });
  it('job roles, and only today’s shift lines, in time order', () => {
    const [a] = mapEngineDesk(
      ['a'],
      rows({
        users: [user('a')],
        members: [{ userId: 'a', jobRoleId: 'r2' }, { userId: 'a', jobRoleId: 'r1' }, { userId: 'b', jobRoleId: 'r9' }],
        shifts: [
          { userId: 'a', jobRoleId: 'r1', weekday: TUESDAY, hoursFrom: '14:00', hoursTo: '18:00' },
          { userId: 'a', jobRoleId: 'r2', weekday: TUESDAY, hoursFrom: '09:00', hoursTo: '13:00' },
          { userId: 'a', jobRoleId: 'r1', weekday: 3, hoursFrom: '09:00', hoursTo: '13:00' },
        ],
      }),
      country,
      TUESDAY
    );
    expect(a.jobRoleIds).toEqual(['r1', 'r2']);
    expect(a.shiftsToday).toEqual([{ jobRoleId: 'r2', from: 540, to: 780 }, { jobRoleId: 'r1', from: 840, to: 1080 }]);
  });
  it('attendance: checked in / out, the first in and the last out; LOGIN is not attendance', () => {
    const at = (iso: string) => new Date(iso);
    const [a, b] = mapEngineDesk(
      ['a', 'b'],
      rows({
        users: [user('a'), user('b')],
        marks: [
          { userId: 'a', kind: 'CHECK_IN', at: at('2026-12-01T07:00:00Z') },
          { userId: 'a', kind: 'CHECK_IN', at: at('2026-12-01T06:00:00Z') },
          { userId: 'a', kind: 'CHECK_OUT', at: at('2026-12-01T13:00:00Z') },
          { userId: 'b', kind: 'LOGIN', at: at('2026-12-01T06:00:00Z') },
        ],
      }),
      country,
      TUESDAY
    );
    expect(a.attendance).toEqual({ checkedIn: true, checkedOut: true, firstInAtMs: Date.parse('2026-12-01T06:00:00Z'), lastOutAtMs: Date.parse('2026-12-01T13:00:00Z') });
    expect(b.attendance).toEqual({ checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null });
  });
  it('keeps the order of the ids it is given and holds no name or phone', () => {
    const out = mapEngineDesk(['z', 'a'], rows({ users: [user('a'), user('z')] }), country, TUESDAY);
    expect(out.map((a) => a.id)).toEqual(['z', 'a']);
    expect(Object.keys(out[0]).join(',')).not.toMatch(/name|phone|address/i);
  });
});

describe('readEngineDesk — the half that asks the injected database', () => {
  const fake = () => {
    const client = {
      user: { findMany: vi.fn(async (_args: { where: Record<string, unknown> }) => [user('a', { shiftStart: '12:00' })]) },
      confirmationJobRoleMember: { findMany: vi.fn(async (_args: { where: Record<string, unknown> }) => [{ userId: 'a', jobRoleId: 'r1' }]) },
      confirmationShift: { findMany: vi.fn(async (_args: { where: Record<string, unknown> }) => [{ userId: 'a', jobRoleId: 'r1', weekday: 2, hoursFrom: '10:00', hoursTo: '16:00' }]) },
      attendanceMark: { findMany: vi.fn(async (_args: { where: Record<string, unknown> }) => [{ userId: 'a', kind: 'CHECK_IN', at: new Date('2026-12-01T07:05:00Z') }]) },
    };
    return client;
  };
  // Tuesday 2026-12-01 13:00 in Damascus (UTC+2 in winter) = 10:00Z
  const ctx = { companyId: 'c1', storeId: 's1', userIds: ['a', 'a'], country, now: new Date('2026-12-01T10:00:00Z') };

  it('reads this company’s and this store’s rows for today in the store’s timezone, and maps them', async () => {
    const client = fake();
    const out = await readEngineDesk(client as unknown as EngineDeskDb, ctx);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'a', workFrom: 720, jobRoleIds: ['r1'], restToday: false, disabled: false });
    expect(out[0].shiftsToday).toEqual([{ jobRoleId: 'r1', from: 600, to: 960 }]);
    expect(out[0].attendance.checkedIn).toBe(true);

    expect(client.user.findMany.mock.calls[0][0].where).toEqual({ id: { in: ['a'] }, companyId: 'c1' });
    const member = client.confirmationJobRoleMember.findMany.mock.calls[0][0].where;
    expect(member).toEqual({ companyId: 'c1', userId: { in: ['a'] }, jobRole: { storeId: 's1', isActive: true } });
    expect(client.confirmationShift.findMany.mock.calls[0][0].where).toMatchObject({ companyId: 'c1', weekday: 2, jobRole: { storeId: 's1', isActive: true } });
    const marks = client.attendanceMark.findMany.mock.calls[0][0].where as { at: { gte: Date; lt: Date } };
    expect(marks).toMatchObject({ companyId: 'c1', kind: { in: ['CHECK_IN', 'CHECK_OUT'] } });
    // the store's day: midnight Damascus = 21:00Z the evening before (UTC+3 all year), for 24 hours
    expect(marks.at.gte.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(marks.at.lt.toISOString()).toBe('2026-12-01T21:00:00.000Z');
  });
  it('with nobody at the desk it reads nothing', async () => {
    const client = fake();
    expect(await readEngineDesk(client as unknown as EngineDeskDb, { ...ctx, userIds: [] })).toEqual([]);
    expect(client.user.findMany).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * THE EMPLOYEE'S NAME (RE2g) — `PATCH /api/users/:id` with `{ action: 'rename', name }`.
 * Display only: users.edit, the reach rule, 2–60 code points after trim, same name = nothing written.
 */

const { db, actor, canActOnUser, held, audit } = vi.hoisted(() => ({
  db: { user: { findUnique: vi.fn(), update: vi.fn() } },
  actor: { current: { id: 'manager', name: 'مدير تجريبي', role: 'MANAGER', companyId: 'c1', status: 'ACTIVE' } as Record<string, unknown> },
  canActOnUser: vi.fn(),
  held: { keys: [] as string[] },
  audit: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/audit', () => ({ logAudit: audit }));
vi.mock('@/lib/auth', () => ({ hashPassword: vi.fn(), resolveSingleCompanyId: async () => 'c1' }));
vi.mock('@/lib/authorization', () => ({
  requirePermission: async (key: string) => {
    if (!held.keys.includes(key)) throw new Error(`Forbidden: missing required permission ${key}`);
    return actor.current;
  },
  can: (_u: unknown, k: string) => held.keys.includes(k),
}));
vi.mock('@/lib/user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/user-permissions')>()),
  canActOnUser: (...a: unknown[]) => canActOnUser(...a),
  canConferRole: async () => ({ ok: true }),
}));

import { PATCH } from './route';

const patch = (body: unknown) =>
  PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'u2' }) });
const REFUSAL = 'الاسم لازم يكون بين 2 و60 حرف';

beforeEach(() => {
  vi.clearAllMocks();
  held.keys = ['users.edit'];
  actor.current = { id: 'manager', name: 'مدير تجريبي', role: 'MANAGER', companyId: 'c1', status: 'ACTIVE' };
  canActOnUser.mockResolvedValue({ ok: true });
  db.user.findUnique.mockResolvedValue({
    id: 'u2', name: 'موظفة تجريبية', email: 'e@x', role: 'MODERATOR', status: 'ACTIVE', companyId: 'c1', assignedBy: null,
  });
  db.user.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'u2', email: 'e@x', role: 'MODERATOR', status: 'ACTIVE', ...data }));
});

describe('rename', () => {
  it('writes the cleaned name and logs before, after and who', async () => {
    const res = await patch({ action: 'rename', name: '  موظفة   تجريبية   ثانية ' });
    expect(res.status).toBe(200);
    expect((await res.json()).user.name).toBe('موظفة تجريبية ثانية');
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u2' }, data: { name: 'موظفة تجريبية ثانية' } }));
    const line = audit.mock.calls[0][0];
    expect(line.action).toBe('USER_RENAMED');
    expect(line.userId).toBe('manager');
    expect(line.previousData.user).toBe('موظفة تجريبية');
    expect(line.newData.user).toBe('موظفة تجريبية ثانية');
    expect(line.newData.changedBy).toBe('مدير تجريبي');
  });

  it.each([[''], ['   '], ['ا'], [' ب '], ['x'.repeat(61)], [undefined], [42], [null]])('%o is refused with one sentence, nothing written', async (name) => {
    const res = await patch({ action: 'rename', name });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(REFUSAL);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('counts code points, not UTF-16 units', async () => {
    // 60 astral characters = 120 units: allowed. 61: refused.
    expect((await patch({ action: 'rename', name: '😀'.repeat(60) })).status).toBe(200);
    expect((await patch({ action: 'rename', name: '😀'.repeat(61) })).status).toBe(400);
    // A single astral character is one, so too short.
    expect((await patch({ action: 'rename', name: '😀' })).status).toBe(400);
  });

  it('the boundaries 2 and 60 pass', async () => {
    expect((await patch({ action: 'rename', name: 'عل' })).status).toBe(200);
    expect((await patch({ action: 'rename', name: 'ع'.repeat(60) })).status).toBe(200);
  });

  it('the same name (even with stray spaces) writes nothing and logs nothing', async () => {
    const res = await patch({ action: 'rename', name: ' موظفة   تجريبية ' });
    expect(res.status).toBe(200);
    expect((await res.json()).unchanged).toBe(true);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe('who may rename', () => {
  it('without users.edit: 403, no lookup, no write', async () => {
    held.keys = [];
    const res = await patch({ action: 'rename', name: 'اسم جديد' });
    expect(res.status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('a user the actor may not act on: refused, nothing written', async () => {
    canActOnUser.mockResolvedValue({ ok: false, status: 403, error: 'لا يمكنك إدارة حساب دوره أوسع من صلاحياتك' });
    const res = await patch({ action: 'rename', name: 'اسم جديد' });
    expect(res.status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('another company\'s user is not found', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'u2', name: 'غريبة', email: 'e@x', role: 'MODERATOR', status: 'ACTIVE', companyId: 'c9', assignedBy: null });
    expect((await patch({ action: 'rename', name: 'اسم جديد' })).status).toBe(404);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('only a SUPER_ADMIN renames a SUPER_ADMIN', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'u2', name: 'مدير أعلى', email: 'e@x', role: 'SUPER_ADMIN', status: 'ACTIVE', companyId: 'c1', assignedBy: null });
    expect((await patch({ action: 'rename', name: 'اسم جديد' })).status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

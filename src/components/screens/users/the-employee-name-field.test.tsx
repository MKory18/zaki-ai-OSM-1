// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { UserNameField } from './UserNameField';

const calls: Array<{ url: string; init: { method?: string; body?: string } }> = [];
let reply: { status: number; body: Record<string, unknown> };

beforeEach(() => {
  calls.length = 0;
  reply = { status: 200, body: { success: true, user: { id: 'u1', name: 'موظفة جديدة' } } };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method?: string; body?: string }) => {
    calls.push({ url, init });
    const res = { ok: reply.status < 300, status: reply.status, json: async () => reply.body, clone: () => res };
    return res;
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the employee name field', () => {
  it('without users.edit: the name is text, no field, no button', () => {
    render(<UserNameField userId="u1" initial="موظفة تجريبية" canEdit={false} />);
    expect(screen.getByText('موظفة تجريبية')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('with the key: sends the rename body and tells the page', async () => {
    const onSaved = vi.fn();
    render(<UserNameField userId="u1" initial="موظفة تجريبية" canEdit onSaved={onSaved} />);
    const input = screen.getByLabelText('اسم الموظف');
    const save = screen.getByRole('button', { name: 'حفظ الاسم' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.clear(input);
    await userEvent.type(input, 'موظفة جديدة');
    await userEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('موظفة جديدة'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/users/u1');
    expect(calls[0].init.method).toBe('PATCH');
    expect(JSON.parse(calls[0].init.body ?? '')).toEqual({ action: 'rename', name: 'موظفة جديدة' });
  });

  it("shows the server's Arabic refusal under the field", async () => {
    reply = { status: 400, body: { error: 'الاسم لازم يكون بين 2 و60 حرف' } };
    const onSaved = vi.fn();
    render(<UserNameField userId="u1" initial="موظفة تجريبية" canEdit onSaved={onSaved} />);
    const input = screen.getByLabelText('اسم الموظف');
    await userEvent.clear(input);
    await userEvent.type(input, 'ب');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ الاسم' }));
    expect(await screen.findByText('الاسم لازم يكون بين 2 و60 حرف')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

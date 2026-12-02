import { describe, expect, it } from 'vitest';
import { EDITOR_MODE_STORAGE_KEY, readEditorMode, writeEditorMode } from './mode';

const memory = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};
const refusing = { getItem: (): string | null => { throw new Error('denied'); }, setItem: (): void => { throw new Error('full'); } };

describe('the editor mode, per user', () => {
  it('nothing stored → simple', () => {
    expect(readEditorMode(memory(), true)).toBe('simple');
  });
  it('pro is read only when wired; a value this build does not know is simple', () => {
    expect(readEditorMode(memory({ [EDITOR_MODE_STORAGE_KEY]: 'pro' }), true)).toBe('pro');
    expect(readEditorMode(memory({ [EDITOR_MODE_STORAGE_KEY]: 'pro' }), false)).toBe('simple');
    expect(readEditorMode(memory({ [EDITOR_MODE_STORAGE_KEY]: 'expert' }), true)).toBe('simple');
  });
  it('write: pro is kept when wired and never written when not', () => {
    const wired = memory();
    expect(writeEditorMode(wired, 'pro', true)).toBe(true);
    expect(wired.data[EDITOR_MODE_STORAGE_KEY]).toBe('pro');
    const off = memory();
    writeEditorMode(off, 'pro', false);
    expect(off.data[EDITOR_MODE_STORAGE_KEY]).toBe('simple');
  });
  it('NEGATIVE: a storage that refuses never throws — read is simple, write says false', () => {
    expect(readEditorMode(refusing, true)).toBe('simple');
    expect(writeEditorMode(refusing, 'simple', true)).toBe(false);
  });
});

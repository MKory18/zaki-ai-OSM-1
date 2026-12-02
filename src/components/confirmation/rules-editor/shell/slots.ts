/**
 * THE SHELL'S MOUNT POINTS (RE3a) — the named places the next pieces of the editor are built into, each a typed prop of `RulesEditorShell` that defaults to `null` and is NOT drawn
 * while it is empty (no empty panel, no placeholder). RE3c/d/e fill them; the shell's tests pin that a filled slot lands in its own named region and an empty one leaves no trace.
 *
 *  · `builderCard` — the rule builder (the one card that writes a rule), above the body.
 *  · `library`     — the library of named rules and templates, a side column beside the body.
 *  · `summary`     — the summary / schedule / «افحص» area, under the body.
 *  · `saveBar`     — the save bar's region, at the foot of the page.
 */
export const SHELL_SLOTS = ['builderCard', 'library', 'summary', 'saveBar'] as const;
export type ShellSlot = (typeof SHELL_SLOTS)[number];

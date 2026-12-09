/** True when a keystroke belongs to a text field, so single key shortcuts stand down. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["button", "checkbox", "radio", "submit", "reset", "file"].includes((target as HTMLInputElement).type);
  return false;
}

/** True while a modal dialog owns focus; page level shortcuts pause then. */
export function overlayOpen(): boolean {
  return !!document.querySelector("dialog[open][data-modal='true']");
}

/** Cmd+Enter on Apple platforms, Ctrl+Enter elsewhere. */
export function isRunChord(e: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.key === "Enter" && (e.metaKey || e.ctrlKey);
}

export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = IS_MAC ? "Cmd" : "Ctrl";

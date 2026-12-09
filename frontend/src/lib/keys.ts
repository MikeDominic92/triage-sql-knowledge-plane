/** True when a keystroke belongs to a text field, so single key shortcuts must stand down. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["button", "checkbox", "radio", "submit", "reset"].includes(type);
  }
  return false;
}

/** True while a modal dialog or popover owns focus; page level shortcuts pause then. */
export function overlayOpen(): boolean {
  return !!document.querySelector('[role="dialog"], [role="listbox"]');
}

/** Cmd+Enter on Apple platforms, Ctrl+Enter elsewhere. */
export function isRunChord(e: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.key === "Enter" && (e.metaKey || e.ctrlKey);
}

export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

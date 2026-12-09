import { useEffect, useId, useRef, type ReactNode } from "react";
import { IconClose } from "./Icons";

/**
 * Native <dialog> wrapper. Modal variants use showModal() for a real focus
 * trap and inert background; the SQL drawer docks non modally with show().
 * Only the header chrome is glass; the body is a solid sheet.
 */
export function Dialog({ open, onClose, title, description, variant, modal = true, children, testId, initialFocus, headerExtra, labelledBy }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  variant: "right" | "bottom" | "palette";
  modal?: boolean;
  children: ReactNode;
  testId?: string;
  initialFocus?: React.RefObject<HTMLElement | null>;
  headerExtra?: ReactNode;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      if (modal) d.showModal();
      else d.show();
      requestAnimationFrame(() => (initialFocus?.current ?? d.querySelector<HTMLElement>("[data-autofocus]") ?? d.querySelector<HTMLElement>("button"))?.focus());
    } else if (!open && d.open) {
      d.close();
      returnTo.current?.focus?.({ preventScroll: true });
    }
  }, [open, modal, initialFocus]);

  return (
    <dialog
      ref={ref}
      className={`dlg dlg-${variant}`}
      data-modal={modal ? "true" : "false"}
      aria-labelledby={labelledBy ?? titleId}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (!modal && e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      onClick={(e) => {
        if (modal && e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="dlg-frame">
          <header className="dlg-head glass">
            <div className="dlg-titles">
              <h2 id={titleId} className="dlg-title">{title}</h2>
              {description && <p className="dlg-desc">{description}</p>}
            </div>
            {headerExtra}
            <button type="button" className="btn btn-icon" onClick={onClose} aria-label={`Close ${title}`}>
              <IconClose />
            </button>
          </header>
          <div className="dlg-body">{children}</div>
        </div>
      )}
    </dialog>
  );
}

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Solid slide over drawer anchored to the right edge. */
export function Drawer({ open, onOpenChange, title, description, children, testId, wide = false, initialFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  testId?: string;
  wide?: boolean;
  initialFocus?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="drawer-backdrop" />
        <Dialog.Popup className={`drawer-popup ${wide ? "drawer-wide" : ""}`} data-testid={testId} initialFocus={initialFocus}>
          <div className="drawer-head">
            <div className="min-w-0 pt-1.5">
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-0.5 text-sm text-ink-2">{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="btn btn-ghost btn-icon" aria-label={`Close ${title}`}>
              <X aria-hidden />
            </Dialog.Close>
          </div>
          <div className="drawer-body">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

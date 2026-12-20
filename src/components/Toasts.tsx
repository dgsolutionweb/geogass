import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { ToastMessage } from "../types";
import { cx } from "../lib/format";

export function Toasts({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cx("toast", `toast--${toast.kind}`)}
          role={toast.kind === "error" ? "alert" : "status"}
        >
          <span className="toast-icon" aria-hidden="true">
            {toast.kind === "error" ? (
              <CircleAlert size={16} />
            ) : toast.kind === "success" ? (
              <CircleCheck size={16} />
            ) : (
              <Info size={16} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}

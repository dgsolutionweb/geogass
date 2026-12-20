import { X } from "lucide-react";
import { useEffect, useRef } from "react";

export function Lightbox({
  src,
  title,
  onClose,
}: {
  src: string;
  title: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Print capturado: ${title}`}
      onClick={onClose}
    >
      <div className="lightbox-panel" onClick={(event) => event.stopPropagation()}>
        <header className="lightbox-bar">
          <div className="lightbox-copy">
            <span className="lightbox-kicker">Print capturado</span>
            <strong title={title}>{title}</strong>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="lightbox-close"
            onClick={onClose}
            aria-label="Fechar print"
            title="Fechar (Esc)"
          >
            <X size={18} />
          </button>
        </header>
        <div className="lightbox-image-wrap">
          <img src={src} alt={`Print da janela ${title}`} draggable={false} />
        </div>
      </div>
    </div>
  );
}

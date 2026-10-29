import { X } from 'lucide-react';
import { useStore } from '../state/store.js';

export default function Toast() {
  const t = useStore((s) => s.ui.toast);
  return (
    <div className="toast-host" aria-live="polite" role="status">
      {t && (
        <div className={`toast is-${t.kind}`} key={t.id}>
          <span>{t.msg}</span>
          <button type="button" aria-label="Dismiss" onClick={() => useStore.getState().setUI({ toast: null })}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}

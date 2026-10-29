import { useEffect } from 'react';
import { useStore, findLayer } from './state/store.js';
import { engine } from './engine.js';
import { deleteLayer, duplicateLayer, pasteFromClipboard, patchLayer } from './actions.js';
import TopBar from './ui/TopBar.jsx';
import PatternPanel from './ui/PatternPanel.jsx';
import ViewerPanel from './ui/ViewerPanel.jsx';
import Inspector from './ui/Inspector.jsx';
import Toast from './ui/Toast.jsx';
import RenderStudio from './ui/RenderStudio.jsx';
import ExportDialog from './ui/ExportDialog.jsx';
import Gallery from './ui/Gallery.jsx';
import { saveProjectFile, autosaveInit } from './export/project.js';
import { loadTemplate } from './templates.js';

export default function App() {
  const view = useStore((s) => s.ui.view);
  const mobileTab = useStore((s) => s.ui.mobileTab || 'pattern');
  const renderOpen = useStore((s) => s.ui.renderOpen);
  const exportOpen = useStore((s) => s.ui.exportOpen);
  const galleryOpen = useStore((s) => s.ui.galleryOpen);

  useEffect(() => {
    engine.start();
    // first visit: open the BANKAI brand template
    autosaveInit(() => loadTemplate('bankai-classic'));
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (/input|textarea|select/i.test(tag) || e.target.isContentEditable) return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateLayer(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProjectFile(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (s.ui.selection) { e.preventDefault(); deleteLayer(); } return; }
      if (e.key === 'Escape') { s.setUI({ selection: null, tool: 'select', renderOpen: false, exportOpen: false, galleryOpen: false }); return; }
      if (!mod && e.key.toLowerCase() === 'v') s.setUI({ tool: 'select' });
      if (!mod && e.key.toLowerCase() === 'h') s.setUI({ tool: 'hand' });
      if (!mod && e.key.toLowerCase() === 't') s.setUI({ tool: 'text' });
      if (e.key.startsWith('Arrow') && s.ui.selection) {
        const l = findLayer(s.doc, s.ui.selection);
        if (!l || l.locked || l.x === undefined) return;
        e.preventDefault();
        const k = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0;
        const dy = e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0;
        patchLayer(l.id, { x: l.x + dx, y: l.y + dy }, `nudge-${l.id}`);
      }
    };
    const onPaste = (e) => {
      if (/input|textarea/i.test(e.target.tagName)) return;
      pasteFromClipboard(e);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
  }, []);

  return (
    <div className={`app view-${view} mtab-${mobileTab}`}>
      <a className="skip-link" href="#inspector">Skip to design controls</a>
      <TopBar />
      <main className="workspace">
        <PatternPanel />
        <ViewerPanel />
        <Inspector />
      </main>
      <nav className="mobile-tabs" aria-label="Workspace">
        {[['pattern', 'Pattern'], ['3d', '3D'], ['edit', 'Edit']].map(([k, t]) => (
          <button key={k} type="button" className={mobileTab === k ? 'is-on' : ''} onClick={() => useStore.getState().setUI({ mobileTab: k })}>{t}</button>
        ))}
      </nav>
      {renderOpen && <RenderStudio />}
      {exportOpen && <ExportDialog />}
      {galleryOpen && <Gallery />}
      <Toast />
    </div>
  );
}

import { useStore } from '../state/store.js';
import DesignTab from './DesignTab.jsx';
import FabricTab from './FabricTab.jsx';
import SceneTab from './SceneTab.jsx';

const TABS = [
  ['design', 'Design'],
  ['fabric', 'Fabric'],
  ['scene', 'Scene'],
];

export default function Inspector() {
  const tab = useStore((s) => s.ui.tab);
  const setUI = useStore((s) => s.setUI);
  return (
    <aside className="panel inspector" id="inspector" aria-label="Design controls">
      <div className="tabs" role="tablist" aria-label="Inspector">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`tabpanel-${k}`} className={tab === k ? 'is-on' : ''} onClick={() => setUI({ tab: k })}>{t}</button>
        ))}
      </div>
      <div className="inspector-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'design' && <DesignTab />}
        {tab === 'fabric' && <FabricTab />}
        {tab === 'scene' && <SceneTab />}
      </div>
    </aside>
  );
}

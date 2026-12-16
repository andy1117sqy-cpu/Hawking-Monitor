import { Camera, Grid3x3, Type, X } from 'lucide-react';

type Props = {
  guides: boolean;
  caption: boolean;
  busy: boolean;
  flashKey: number;
  onGuides: () => void;
  onCaption: () => void;
  onCapture: () => void;
  onExit: () => void;
};

export function PhotoOverlay({ guides, caption, busy, flashKey, onGuides, onCaption, onCapture, onExit }: Props) {
  return (
    <>
      {guides && <div className="photo-guides" aria-hidden="true"><span /><span /><span /><span /></div>}
      {flashKey > 0 && <div key={flashKey} className="shutter-flash" aria-hidden="true" />}
      <section className="photo-bar" aria-label="Photo mode">
        <span className="eyebrow">PHOTO MODE</span>
        <button aria-pressed={guides} className={guides ? 'active' : ''} onClick={onGuides}><Grid3x3 size={15} /> Guides</button>
        <button aria-pressed={caption} className={caption ? 'active' : ''} onClick={onCaption}><Type size={15} /> Caption</button>
        <button className="primary-button capture-button" disabled={busy} onClick={onCapture}>
          <Camera size={15} /> {busy ? 'Saving…' : 'Capture'} <kbd>Enter</kbd>
        </button>
        <button className="icon-button" aria-label="Leave photo mode" onClick={onExit}><X size={16} /></button>
      </section>
    </>
  );
}

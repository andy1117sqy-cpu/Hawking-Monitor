import { Check, X } from 'lucide-react';
import type { Alignment, ScreenPoint } from '../pisa/calibration';
import { formatRoll } from '../viewer/pose';

export type CalibrationState = { stage: 'select' | 'verify' | 'done'; points: ScreenPoint[]; result?: Alignment; waiting?: boolean };

type Props = { state: CalibrationState; onClose: () => void; onAdjust: (roll: number) => void; onSave: () => void; onRestart: () => void };

export function CalibrationPanel({ state, onClose, onAdjust, onSave, onRestart }: Props) {
  const heading = state.waiting ? 'Waiting for the camera to settle…'
    : state.stage === 'done' ? (state.result?.verified ? 'Axis aligned within 1°' : 'Refine the alignment')
    : `${state.stage === 'verify' ? 'Verify: ' : ''}click the tower’s ${state.points.length ? 'top' : 'base'} center`;
  return (
    <section className="calibration-panel" aria-label="Pisa calibration">
      <div className="panel-header">
        <span className="eyebrow">MANUAL PISA CALIBRATION</span>
        <button className="icon-button" aria-label="Close calibration" onClick={onClose}><X size={15} /></button>
      </div>
      <strong>{heading}</strong>
      <p>
        {state.stage === 'select' ? 'Choose two points on the visible central axis. Keep the reference camera still.'
          : state.stage === 'verify' ? 'After the camera settles, select the axis again to measure residual lean.'
          : `Measured residual: ${state.result?.residual.toFixed(2)}°. This is a manual screen measurement.`}
      </p>
      {state.result && (
        <label className="calibration-slider">
          Fine-adjust roll <span>{formatRoll(state.result.roll)}</span>
          <input aria-label="Calibration roll angle" type="range" min={-20} max={20} step={0.1} value={state.result.roll}
            onChange={event => onAdjust(Number(event.target.value))} />
        </label>
      )}
      {state.stage === 'done' && (
        <div className="calibration-actions">
          <button className="primary-button" disabled={!state.result?.verified} onClick={onSave}><Check size={14} /> Save calibration</button>
          <button className="quiet-button" onClick={onRestart}>Start again</button>
        </div>
      )}
    </section>
  );
}

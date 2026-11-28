import { fmtTime } from "../utils.js";

/** Start / end inputs with live validation. `check` comes from checkRange(). */
export default function RangeRow({ label, start, end, onStart, onEnd, check, onRemove, idBase }) {
  const touched = start.trim() || end.trim();
  return (
    <div>
      {label && <p className="mb-1.5 text-sm font-medium text-[#dcdce8]">{label}</p>}
      <div className="flex items-end gap-3">
        <label className="flex-1 text-sm text-mute" htmlFor={`${idBase}-s`}>Start
          <input id={`${idBase}-s`} className="field tnum mt-1.5" placeholder="0:30" inputMode="numeric" autoComplete="off"
            value={start} onChange={(e) => onStart(e.target.value)} />
        </label>
        <label className="flex-1 text-sm text-mute" htmlFor={`${idBase}-e`}>End
          <input id={`${idBase}-e`} className="field tnum mt-1.5" placeholder="1:45" inputMode="numeric" autoComplete="off"
            value={end} onChange={(e) => onEnd(e.target.value)} />
        </label>
        {onRemove && <button type="button" className="btn-quiet h-[46px] px-3" aria-label="Remove this range" onClick={onRemove}>✕</button>}
      </div>
      {touched && check.error && <p role="alert" className="mt-1.5 text-sm text-red-300">{check.error}</p>}
      {touched && !check.error && (
        <p className="tnum mt-1.5 text-sm text-mute">
          Clip length {fmtTime(check.len)}{check.note ? ` · ${check.note}` : ""}
        </p>
      )}
    </div>
  );
}

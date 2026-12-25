import { useState } from "react";
import type { ReactNode } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import type { LiveConfig } from "./live";
import { readPresets, readRegulars, removePreset, removeRegular, savePreset, saveRegular } from "./presets";
import type { Regular, TablePreset } from "./presets";
import { formatAmount, isTendency } from "./types";
import type { Style } from "./types";

const STORAGE_ERROR = "Couldn’t save. Browser storage is full or unavailable.";

export function SavedTables({ config, stacks, valid, onLoad }: {
  config: LiveConfig;
  stacks: number[];
  valid: boolean;
  onLoad: (preset: TablePreset) => void;
}) {
  const [presets, setPresets] = useState(readPresets);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const exists = presets.some((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const apply = (next: TablePreset[] | null, message: string) => {
    setFailed(!next);
    setStatus(next ? message : STORAGE_ERROR);
    if (next) setPresets(next);
  };
  const save = () => {
    if (valid && name.trim()) apply(savePreset(name, config, stacks), `Saved “${name.trim()}”.`);
  };
  return (
    <div className="saved-tables">
      {presets.length > 0 && (
        <>
          <p className="saved-title">Saved tables <small>loading one starts a fresh game</small></p>
          <ul className="saved-list">
            {presets.map((p) => {
              const money = (n: number) => formatAmount(p.config.currency, n);
              return (
                <li key={p.id}>
                  <button type="button" className="saved-item" onClick={() => { onLoad(p); setName(p.name); setFailed(false); setStatus(`Loaded “${p.name}”.`); }}>
                    <strong>{p.name}</strong>
                    <small>{money(p.config.smallBlind)}/{money(p.config.bigBlind)} · {p.config.players}-max · buy-in {money(p.config.buyIn)}</small>
                  </button>
                  <button type="button" className="saved-remove" aria-label={`Delete saved table ${p.name}`} onClick={() => apply(removePreset(p.id), `Deleted “${p.name}”.`)}>
                    <Trash2 size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <button type="button" className="disclose" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bookmark size={14} /> Save this table as a preset
      </button>
      {open && (
        <div className="saved-form grow-in">
          <input
            aria-label="Preset name"
            maxLength={40}
            value={name}
            placeholder="Friday $1/$2 6-Max"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") save(); }}
          />
          <button type="button" className="pill wide" disabled={!valid || !name.trim()} onClick={save}>
            {exists ? "Update preset" : "Save preset"}
          </button>
        </div>
      )}
      <p className={failed ? "error" : "wizard-note small"} role="status">{status}</p>
    </div>
  );
}

/** The roster sits above the seat fields (children); saving the seat's player sits below them. */
export function SeatRegulars({ name, style, note, onAssign, children }: {
  name: string;
  style: Style;
  note: string;
  onAssign: (regular: Regular) => void;
  children: ReactNode;
}) {
  const [regulars, setRegulars] = useState(readRegulars);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const exists = regulars.some((r) => r.name.toLowerCase() === name.trim().toLowerCase());
  const apply = (next: Regular[] | null, message: string) => {
    setFailed(!next);
    setStatus(next ? message : STORAGE_ERROR);
    if (next) setRegulars(next);
  };
  return (
    <>
      {regulars.length > 0 && (
        <div className="saved-tables">
          <p className="saved-title">
            Regulars <small>tap to seat</small>
            <button type="button" className="text-button" aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? "Done" : "Edit list"}
            </button>
          </p>
          <ul className="saved-list regulars">
            {regulars.map((r) => (
              <li key={r.id}>
                <button type="button" className="saved-item" onClick={() => onAssign(r)}>
                  <strong>{r.name}</strong>
                  <small>{r.style}{r.note ? ` · ${r.note}` : ""}</small>
                </button>
                {editing && (
                  <button type="button" className="saved-remove" aria-label={`Remove regular ${r.name}`} onClick={() => apply(removeRegular(r.id), `Removed ${r.name}.`)}>
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
      <div className="saved-tables">
        <div className="saved-form">
          <button
            type="button"
            className="pill wide"
            disabled={!name.trim() || !isTendency(style)}
            onClick={() => { if (isTendency(style)) apply(saveRegular(name, style, note), `Saved ${name.trim()} to regulars.`); }}
          >
            <Bookmark size={14} /> {exists ? "Update regular" : "Save as regular"}
          </button>
          {!isTendency(style) && <span className="wizard-note small">Pick a tendency preset to save this player.</span>}
        </div>
        <p className={failed ? "error" : "wizard-note small"} role="status">{status}</p>
      </div>
    </>
  );
}

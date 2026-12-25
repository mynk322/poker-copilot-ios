import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { parseQuickHand } from "./quick-entry";
import type { TableState } from "./types";

const examples = [
  ["Flop · Station", "AsKd BTN, flop Kc8c8h, pot 24, call 8, vs calling station"],
  ["Turn · Nit", "AhKh CO, turn Qs Js 2c 9d, pot 45, call 15, stack 180, vs nit"],
  ["Preflop · TAG", "QsQh UTG, pot 6, call 2, vs tag"],
] as const;

export function QuickEntry({ table, onApply, onClose }: {
  table: TableState;
  onApply: (table: TableState) => void;
  onClose?: () => void;
}) {
  const [input, setInput] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const hint = useId();
  const inline = !!onClose;
  const parsed = useMemo(() => input.trim() ? parseQuickHand(input, table) : null, [input, table]);
  useEffect(() => {
    if (inline) field.current?.focus();
  }, [inline]);

  return (
    <form
      className={`quick-spot${inline ? " quick-spot-inline" : ""}`}
      onSubmit={event => { event.preventDefault(); if (parsed?.ok) onApply(parsed.table); }}
      onKeyDown={event => { if (event.key === "Escape") onClose?.(); }}
      aria-label="Quick hand entry"
    >
      <div className="quick-spot-line">
        <input
          ref={field}
          aria-label="One-line hand"
          aria-describedby={hint}
          aria-invalid={parsed?.ok === false || undefined}
          type="text"
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder={examples[0][1]}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={240}
        />
        <button className="primary-button" type="submit" disabled={!parsed?.ok}>
          Apply spot <ArrowRight size={15} aria-hidden="true" />
        </button>
        {onClose && <button className="icon-button" type="button" onClick={onClose} aria-label="Close quick entry"><X size={18} /></button>}
      </div>
      <div id={hint} className="quick-spot-preview" aria-live="polite">
        {!parsed ? <p className="help-text">Start with your two cards, then add position, board and amounts.</p>
          : !parsed.ok ? <p className="quick-spot-error">{parsed.error}</p>
            : <>
                <ul aria-label="Parsed spot">{parsed.summary.map(part => <li key={part}>{part}</li>)}</ul>
                {parsed.potNote && <p className="pot-clamp-note">{parsed.potNote}</p>}
                {parsed.table.street === 3 && parsed.table.toCall > 0 &&
                  <p className="help-text">Add the bettor’s range in Betting context for river advice.</p>}
              </>}
      </div>
      <div className="quick-spot-examples" aria-label="Example spots">
        {examples.map(([label, example]) => (
          <button className="secondary-button" type="button" key={label} onClick={() => { setInput(example); field.current?.focus(); }}>
            {label}
          </button>
        ))}
      </div>
    </form>
  );
}

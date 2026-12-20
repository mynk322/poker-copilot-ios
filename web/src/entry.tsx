import {useEffect,useId,useRef,useState} from "react";
import type {ReactNode} from "react";
import {Check,Info,Minus,Plus,ScanLine,LoaderCircle} from "lucide-react";
import {BOARD_COUNT,PREFLOP_ACTIONS,RANKS,STREET_ACTIONS,STREETS,STYLES,SUITS,SUIT_NAMES,SYMBOLS,cardName,freshHand,moveStreet,newPlayer,tableError} from "./types";
import type {Card,TableState} from "./types";
import {Modal,PlayingCard} from "./components";
import {normalizedTable,repositionTable} from "./betting";
import {parseRange} from "./ranges";
import type {ScanResult} from "./recognition/layout";
import {changePhotoStreet,streetForBoardSlots} from "./table-street";
import {CURRENCIES} from "./journal";
const clone=<T,>(v:T):T=>structuredClone(v);
function EditorFrame({embedded,children,onClose}:{embedded:boolean;children:ReactNode;onClose:()=>void}) {
  const ref = useRef<HTMLElement>(null);
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    if (!embedded) return;
    ref.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
    return () => {
      if (opener.current?.isConnected) opener.current.focus({preventScroll:true});
    };
  }, [embedded]);
  return embedded ? <section
    ref={ref}
    className="inline-picker"
    aria-label="Choose cards from the photo"
  >{children}</section> : <Modal title="Make it your hand." eyebrow="The full deck" onClose={onClose} wide>{children}</Modal>;
}

export function CardEditor({
  table,
  initialHero,
  initialIndex,
  embedded = false,
  photoUrl,
  onApply,
  onClose,
}: {
  table: TableState;
  initialHero: boolean;
  initialIndex: number;
  embedded?: boolean;
  photoUrl?: string;
  onApply: (t: TableState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => clone(table));
  const [target, setTarget] = useState({
    hero: initialHero,
    index: initialIndex,
  });
  const [suit, setSuit] = useState("s");
  const suitId = useId();
  const [error, setError] = useState("");
  const setCard = (card: Card | null) => {
    setError("");
    setDraft((current) => {
      let next = clone(current);
      if (!target.hero && card) next = moveStreet(next, Math.max(next.street, target.index < 3 ? 1 : target.index - 1));
      const group = target.hero ? next.hero : next.board;
      group[target.index] = card;
      return next;
    });
    if (card) {
      const group = target.hero ? draft.hero : draft.board;
      const count = target.hero
        ? 2
        : Math.max(
            BOARD_COUNT[draft.street],
            initialIndex < 3 ? 3 : initialIndex + 1,
          );
      const empty = Array.from({ length: count }, (_, i) => i).find(
        (i) => i !== target.index && !group[i],
      );
      if (empty !== undefined) setTarget({ ...target, index: empty });
    }
  };
  const currentCard = (target.hero ? draft.hero : draft.board)[target.index];
  const used = [...draft.hero, ...draft.board].filter(
    (c) => c && c !== currentCard,
  );
  return (
    <EditorFrame embedded={embedded} onClose={onClose}>
      {photoUrl && <img className="photo-reference" src={photoUrl} alt="Uploaded table reference while choosing cards" />}
      <p className="muted">
        Choose a slot, then a card. Dimmed cards are already used in your hand or board.
      </p>
      <div className="editor-groups">
        <div>
          <p className="eyebrow">Your cards</p>
          <div className="card-row">
            {draft.hero.map((card, i) => (
              <PlayingCard
                key={i}
                card={card}
                small
                selected={target.hero && target.index === i}
                label={`Edit hole card ${i + 1}: ${cardName(card)}`}
                onClick={() => setTarget({ hero: true, index: i })}
              />
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow">Community cards</p>
          <div className="card-row">
            {draft.board.map((card, i) => (
              <PlayingCard
                key={i}
                card={card}
                small
                selected={!target.hero && target.index === i}
                label={`Edit board card ${i + 1}: ${cardName(card)}`}
                onClick={() => setTarget({ hero: false, index: i })}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="suit-tabs" role="tablist" aria-label="Card suit">
        {SUITS.map((s, i) => (
          <button
            role="tab"
            id={`${suitId}-${s}`}
            aria-controls={`${suitId}-deck`}
            tabIndex={suit===s ? 0 : -1}
            aria-selected={suit === s}
            key={s}
            className={`${suit === s ? "active" : ""} ${"hd".includes(s) ? "red" : ""}`}
            onClick={() => setSuit(s)}
            onKeyDown={e=>{
              const index=e.key==='ArrowRight' ? (i+1)%4 : e.key==='ArrowLeft' ? (i+3)%4 : e.key==='Home' ? 0 : e.key==='End' ? 3 : -1;
              if(index>=0) {e.preventDefault();setSuit(SUITS[index]);document.getElementById(`${suitId}-${SUITS[index]}`)?.focus();}
            }}
          >
            {SYMBOLS[s]} <span>{SUIT_NAMES[s]}</span>
          </button>
        ))}
      </div>
      <div className="deck-grid" role="tabpanel" id={`${suitId}-deck`} aria-labelledby={`${suitId}-${suit}`}>
        {RANKS.map((rank) => {
          const c = rank + suit;
          return (
            <PlayingCard
              key={c}
              small
              card={c}
              disabled={used.includes(c)}
              label={`Select ${cardName(c)}${used.includes(c) ? ", already in use" : ""}`}
              onClick={() => setCard(c)}
            />
          );
        })}
      </div>
      <div className="editor-helper" aria-live="polite">
        <span>
          <span className="selection-dot" />{" "}
          {target.hero
            ? `Your card ${target.index + 1}`
            : `Board card ${target.index + 1}`}{" "}
          selected
        </span>
        <button
          className="text-button"
          onClick={() => setCard(null)}
          disabled={!currentCard}
        >
          Clear card
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary-button"
          onClick={() => {
            if (
              !embedded &&
              draft.board.slice(0, BOARD_COUNT[draft.street]).some((c) => !c) &&
              draft.board.some(Boolean)
            ) {
              setError(
                "Fill every board slot for this street, or clear the board and start preflop.",
              );
              return;
            }
            onApply({ ...draft, example: false });
            onClose();
          }}
        >
          Apply cards <Check size={17} />
        </button>
      </div>
    </EditorFrame>
  );
}

export function Setup({
  table,
  player,
  context,
  onApply,
  onClose,
}: {
  table: TableState;
  player?: number;
  context?: boolean;
  onApply: (t: TableState, callEdited: boolean) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => clone(table));
  const [tab, setTab] = useState(context ? 'betting' : player !== undefined ? "players" : "table");
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const callEdited = useRef(false);
  function changePositions(dealer: number, players = draft.players) {
    if (validateForm()) setDraft(repositionTable(draft,dealer,players));
  }
  function validateForm() {
    const invalid=Array.from(formRef.current!.elements).find(el=>(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && !el.checkValidity()) as HTMLInputElement | undefined;
    if(!invalid) return true;
    setTab(invalid.closest('.advanced-context') ? 'betting' : invalid.closest('[data-players]') ? 'players' : 'table');
    setError(`Please correct ${invalid.closest('label')?.querySelector('span')?.textContent || 'the highlighted input'}.`);
    requestAnimationFrame(()=>{invalid.focus();invalid.reportValidity();});
    return false;
  }
  function amount(
    label: string,
    key:
      | "pot"
      | "toCall"
      | "stack"
      | "smallBlind"
      | "bigBlind"
      | "minRaise"
      | "committed",
    helper?: string,
  ) {
    return (
      <label className="field">
        <span>{label}</span>
        <div className="amount-input">
          <span>
            {{ USD: "$", EUR: "€", GBP: "£", INR: "₹" }[draft.currency]}
          </span>
          <input
            required
            type="number"
            inputMode="decimal"
            min={key === "bigBlind" ? "0.01" : "0"}
            max="1000000000"
            step="0.01"
            value={draft[key] ?? 0}
            onChange={(e) => {
              if (key === "toCall") callEdited.current = true;
              setDraft({
                ...draft,
                [key]: e.target.value === "" ? "" : Number(e.target.value),
              } as TableState);
            }}
          />
        </div>
        {helper && <small>{helper}</small>}
      </label>
    );
  }
  return (
    <Modal
      title="Set your table."
      eyebrow="A little context. A clearer decision."
      onClose={onClose}
      wide
    >
      <div className="segmented modal-tabs">
        <button
          className={tab === "table" ? "active" : ""}
          onClick={() => setTab("table")}
        >
          Table & stakes
        </button>
        <button
          className={tab === "players" ? "active" : ""}
          onClick={() => setTab("players")}
        >
          Players & positions
        </button>
        <button className={tab==='betting' ? 'active' : ''} onClick={()=>setTab('betting')}>Betting context</button>
      </div>
      <form
        noValidate
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          if(!validateForm()) return;
          if (draft.smallBlind > draft.bigBlind) {
            setError("The small blind cannot exceed the big blind.");
            setTab("table");
            return;
          }
          onApply(normalizedTable({ ...draft, example: false, bettingConfirmed:true }), callEdited.current);
          onClose();
        }}
      >
        <div hidden={tab !== "table"}>
          <div className="form-grid">
            <label className="field">
              <span>Currency</span>
              <select
                value={draft.currency}
                onChange={(e) =>
                  setDraft({ ...draft, currency: e.target.value })
                }
              >
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Game</span>
              <div className="static-input">No-limit Texas Hold’em</div>
            </label>
            {amount("Small blind", "smallBlind")}
            {amount("Big blind", "bigBlind")}
            {amount(
              "Current pot",
              "pot",
              "Includes all bets already on the table.",
            )}
            {amount(
              "Amount to call",
              "toCall",
              "The extra amount you owe, not the total bet.",
            )}
            {amount("Your remaining stack", "stack")}
            {amount(
              "Minimum raise to",
              "minRaise",
              "Your total bet on this street, including chips already committed.",
            )}
          </div>
          <div className="notice">
            <Info size={17} />
            <p>
              Single-pot cash-game study. Side pots, rake, tournament ICM, and
              full betting sequences aren’t modeled.
            </p>
          </div>
        </div>
        <div data-players hidden={tab !== "players"}>
          <div className="player-count">
            <div>
              <strong>Seats at the table</strong>
              <p>Including you · 2–10 players</p>
            </div>
            <div className="stepper">
              <button
                type="button"
                aria-label="Remove one player"
                disabled={draft.players.length === 1}
                onClick={() =>
                  changePositions(Math.min(draft.dealer, draft.players.length - 1), draft.players.slice(0, -1))
                }
              >
                <Minus size={16} />
              </button>
              <span>{draft.players.length + 1}</span>
              <button
                type="button"
                aria-label="Add one player"
                disabled={draft.players.length === 9}
                onClick={() =>
                  changePositions(draft.dealer, [...draft.players, newPlayer(draft.players.length + 1)])
                }
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          <label className="field dealer-field">
            <span>Dealer button</span>
            <select
              value={draft.dealer}
              onChange={(e) =>
                changePositions(Number(e.target.value))
              }
            >
              <option value={0}>You · dealer</option>
              {draft.players.map((p, i) => (
                <option key={p.id} value={i + 1}>
                  {p.name} · seat {i + 1}
                </option>
              ))}
            </select>
            <small>Changing positions updates posted blinds. Review the amounts before saving.</small>
          </label>
          <div className="player-edit-list">
            {draft.players.map((p, i) => (
              <div
                className={`player-editor ${player === i ? "highlight" : ""}`}
                key={p.id}
              >
                <div className="seat-number">{i + 1}</div>
                <div className="player-fields">
                  <label className="sr-only" htmlFor={`name-${p.id}`}>
                    Seat {i + 1} name
                  </label>
                  <input
                    id={`name-${p.id}`}
                    aria-label={`Seat ${i + 1} name`}
                    required
                    maxLength={30}
                    value={p.name}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <label className="sr-only" htmlFor={`style-${p.id}`}>
                    Seat {i + 1} playing style
                  </label>
                  <select
                    id={`style-${p.id}`}
                    value={p.style}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i
                            ? { ...x, style: e.target.value as typeof p.style }
                            : x,
                        ),
                      })
                    }
                  >
                    {STYLES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <label className="toggle-field">
                  <input
                    type="checkbox"
                    aria-label={`${p.name || `Seat ${i+1}`} in hand`}
                    checked={p.active}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i ? { ...x, active: e.target.checked } : x,
                        ),
                      })
                    }
                  />
                  <span className="toggle" />
                  <small>{p.active ? "In hand" : "Folded"}</small>
                </label>
              </div>
            ))}
          </div>
          <p className="help-text">
            Styles and actions estimate starting ranges, not known cards.
            “Unknown” uses an average player profile; unacted blinds stay wide.
          </p>
        </div>
        <section className="advanced-context" hidden={tab!=='betting'}>
          <h3>
            Betting context <span>For a more informed estimate</span>
          </h3>
          <div className="advanced-fields">
            {amount(
              "Your chips already committed this street",
              "committed",
              "Not included in your remaining stack.",
            )}
            <label className="check-field">
              <input
                type="checkbox"
                checked={draft.aggressor || false}
                onChange={(e) =>
                  setDraft({ ...draft, aggressor: e.target.checked })
                }
              />
              <span>You made the last preflop raise</span>
            </label>
            {draft.players.map((p, i) => (
              <div className="action-editor" key={p.id}>
                <strong>{p.name}</strong>
                <label className="field">
                  <span>Remaining stack · 0 means all-in</span>
                  <input type="number" min="0" max="1000000000" step="0.01" required value={p.stack}
                    onChange={e => setDraft({...draft, players: draft.players.map((x,j) => i === j ? {...x, stack: e.target.value === '' ? '' as unknown as number : Number(e.target.value)} : x)})} />
                </label>
                <label className="field">
                  <span>Committed this street</span>
                  <input type="number" min="0" max="1000000000" step="0.01" required value={p.committed ?? 0}
                    onChange={e => setDraft({...draft, players: draft.players.map((x,j) => i === j ? {...x, committed: e.target.value === '' ? '' as unknown as number : Number(e.target.value)} : x)})} />
                </label>
                <label className="field">
                  <span>Explicit range · optional, overrides inferred range</span>
                  <input value={p.range || ''} maxLength={4000} placeholder="QQ+, AKs, AKo, A5s:0.5"
                    onChange={e=>setDraft({...draft,players:draft.players.map((x,j)=>i===j?{...x,range:e.target.value}:x)})}
                    onBlur={e=>{ try { if(e.target.value.trim()) parseRange(e.target.value); e.target.setCustomValidity(''); } catch(problem) {e.target.setCustomValidity(String(problem));} }} />
                  <small>Use pairs, suited (s), offsuit (o), exact cards, +, intervals, and :0–1 weights. Include bluffs when appropriate.</small>
                </label>
                <label className="field">
                  <span>Preflop action</span>
                  <select
                    value={p.preflop || "unknown"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                preflop: e.target.value as typeof p.preflop,
                              }
                            : x,
                        ),
                      })
                    }
                  >
                    {PREFLOP_ACTIONS.map((a) => (
                      <option value={a} key={a}>
                        {a === "threeBet"
                          ? "Re-raised (3-bet)"
                          : a === 'fourBet' ? 'Four-bet' : a === 'squeeze' ? 'Squeeze'
                          : a === "unknown"
                            ? "Unknown"
                            : a[0].toUpperCase() + a.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>This street</span>
                  <select
                    value={p.action || "none"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                action: e.target.value as typeof p.action,
                              }
                            : x,
                        ),
                      })
                    }
                  >
                    {STREET_ACTIONS.map((a) => (
                      <option value={a} key={a}>
                        {a === "none"
                          ? "Unknown / not acted"
                          : a[0].toUpperCase() + a.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ))}
          </div>
        </section>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary-button"
            type="submit"
          >
            Save table <Check size={17} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PhotoEntry({
  table,
  onApply,
  onClose,
}: {
  table: TableState;
  onApply: (t: TableState) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [recognition, setRecognition] = useState<ScanResult | null>(null);
  const emptyPhotoTable = () => freshHand(table);
  const [draft, setDraft] = useState(emptyPhotoTable);
  const [imageReady,setImageReady]=useState(false);
  const [countConfirmed,setCountConfirmed]=useState(false);
  const [reviewed,setReviewed]=useState(false);
  const choosingFile=useRef(false);
  const [editing, setEditing] = useState<{
    hero: boolean;
    index: number;
  } | null>(null);
  const [error, setError] = useState("");
  const urlRef = useRef("");
  const scanRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      scanRef.current?.abort();
      URL.revokeObjectURL(urlRef.current);
    };
  }, []);
  useEffect(()=>{const focused=()=>setTimeout(()=>{choosingFile.current=false},300);window.addEventListener('focus',focused);return()=>window.removeEventListener('focus',focused)},[]);
  async function loadPhoto(file?: File) {
    choosingFile.current=false;
    if (!file) return;
    setError("");
    setRecognition(null);
    setImageReady(false);setReviewed(false);setCountConfirmed(false);setDraft(emptyPhotoTable());setUrl('');
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(
        "Choose a JPEG, PNG, or WebP image. On iPhone, export HEIC as JPEG first.",
      );
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("Choose a photo smaller than 15 MB.");
      return;
    }
    URL.revokeObjectURL(urlRef.current);
    const nextUrl = URL.createObjectURL(file);
    urlRef.current = nextUrl;
    setBusy(true);
    setStatus("Looking for cards and occupied seats on this device…");
    const scan = new AbortController();
    scanRef.current?.abort();
    scanRef.current = scan;
    let decoded=false;
    try {
      const img = new Image();
      img.src = nextUrl;
      await img.decode();
      if(!img.naturalWidth || !img.naturalHeight) throw new Error('Invalid image');
      decoded=true;
      if(scan.signal.aborted) return;
      setUrl(nextUrl);setImageReady(true);
      const { recognizeTablePhoto } = await import("./recognition/scan");
      const result = await recognizeTablePhoto(file, scan.signal);
      if (scan.signal.aborted) return;
      setRecognition(result);
      const card = (read: ScanResult["board"][number]) => read?.issue ? null : read?.card ?? null;
      const hero = Array.from({ length: 2 }, (_, i) => card(result.holeCards[i]));
      const board = Array.from({ length: 5 }, (_, i) => card(result.board[i]));
      setDraft((current) => ({ ...moveStreet(current, streetForBoardSlots(result.board.length)), hero, board }));
      setStatus([...hero, ...board].some(Boolean)
        ? "Review the detected cards and confirm your table."
        : "No cards could be filled in confidently. Enter them below.");
    } catch {
      if (!scan.signal.aborted) {
        if(!decoded) {setError('This image cannot be opened. Choose a valid JPEG, PNG or WebP photo.');setUrl('');setImageReady(false);}
        setStatus(
          'Recognition couldn’t read this photo. If the photo is visible, enter the cards and player count manually.',
        );
      }
    } finally {
      if (!scan.signal.aborted) setBusy(false);
    }
  }
  const suggestions = recognition ? [...new Set([
    ...recognition.holeCards, ...recognition.board, ...recognition.unassignedCards,
  ].flatMap((read) => read?.issue && read.card ? [read.card] : []))].slice(0, 8) : [];
  return (
    <>
    <Modal
      title="Bring the table in."
      eyebrow="Photo-assisted setup"
      onClose={onClose}
      preventCancel={()=>{
        if (choosingFile.current) return true;
        if (editing) {setEditing(null);return true;}
        return false;
      }}
      wide
    >
      <div hidden={!!editing}>
      <p className="muted">
        Upload a table photo, then confirm the cards. Your photo never leaves
        this browser.
      </p>
      <label className={`photo-upload ${url ? "has-photo" : ""}`}>
        {url ? (
          <img
            src={url}
            alt="Your uploaded poker table for reviewing the visible cards"
          />
        ) : (
          <>
            <ScanLine size={34} strokeWidth={1} />
            <strong>A clearer picture of your hand.</strong>
            <span>Choose a photo · JPEG, PNG, WebP · up to 15 MB</span>
          </>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void loadPhoto(e.target.files?.[0])}
          disabled={busy}
          aria-label="Upload poker table photo"
          onClick={()=>{choosingFile.current=true}}
        />
      </label>
      {url && (
        <div className="ocr-status">
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Info size={16} />
          )}
          <span>{status}</span>
        </div>
      )}
      {suggestions.length > 0 && (
        <p className="rank-hints">
          Uncertain card reads:{" "}
          {suggestions.map((card) => (
            <span key={card}>{card[0] === "T" ? "10" : card[0]}{SYMBOLS[card[1]]}</span>
          ))}
        </p>
      )}
      <div className="notice">
        <Info size={17} />
        <p>
          {recognition?.warnings.join(" ") || "Review the photo and confirm every field before applying."}
        </p>
      </div>
      <div className="editor-groups">
        <div>
          <p className="eyebrow">Your cards</p>
          <div className="card-row">
            {draft.hero.map((c, i) => (
              <PlayingCard
                card={c}
                small
                key={i}
                label={`Confirm hole card ${i + 1}`}
                disabled={busy}
                onClick={() => setEditing({ hero: true, index: i })}
              />
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow">Community cards</p>
          <div className="card-row">
            {draft.board.map((c, i) => (
              <PlayingCard
                card={c}
                small
                key={i}
                label={`Confirm board card ${i + 1}`}
                disabled={busy}
                onClick={() => setEditing({ hero: false, index: i })}
              />
            ))}
          </div>
        </div>
      </div>
      <label className="field">
        <span>Street in this photo</span>
        <select
          value={draft.street}
          disabled={!imageReady || busy}
          onChange={(e) => {
            const street = Number(e.target.value);
            setDraft((current) => changePhotoStreet(current, street));
            setError("");
            setReviewed(false);
          }}
        >
          {STREETS.map((street, i) => <option key={street} value={i}>{street}</option>)}
        </select>
        <small>Choose an earlier street to discard any later board slots.</small>
      </label>
      <label className="field">
        <span>Players, including you</span>
        {recognition?.playerCount && (
          <span className="muted" data-seat-estimate={recognition.playerCount.count}>
            Photo estimate: {recognition.playerCount.count} {recognition.playerCount.issue === "visible-people" ? "visible people" : "players"}.
            Check and choose the actual count.
          </span>
        )}
        <select
          value={countConfirmed ? draft.players.length + 1 : ''}
          onChange={(e) => {
            setCountConfirmed(true);setReviewed(false);
            const count = Number(e.target.value) - 1;
            const players = Array.from(
              { length: count },
              (_, i) => draft.players[i] || newPlayer(i + 1),
            );
            setDraft({
              ...draft,
              players,
              dealer: Math.min(draft.dealer, count),
            });
          }}
        >
          <option value="" disabled>Confirm visible player count</option>
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i} value={i + 2}>
              {i + 2} players
            </option>
          ))}
        </select>
      </label>
      <label className="check-field"><input type="checkbox" checked={reviewed} disabled={!imageReady || busy} onChange={e=>setReviewed(e.target.checked)}/><span>I checked every card and the player count against this photo.</span></label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary-button"
          disabled={!imageReady || busy || !countConfirmed || !reviewed}
          onClick={() => {
            const problem = tableError(draft);
            if (problem) {
              setError(problem);
              return;
            }
            onApply({ ...draft, example: false });
            onClose();
          }}
        >
          Confirm table <Check size={17} />
        </button>
      </div>
      </div>
    {editing && <CardEditor
      embedded
      photoUrl={url}
      table={draft}
      initialHero={editing.hero}
      initialIndex={editing.index}
      onApply={t=>{setDraft(t);setError("");setReviewed(false)}}
      onClose={() => setEditing(null)}
    />}
    </Modal>
    </>
  );
}

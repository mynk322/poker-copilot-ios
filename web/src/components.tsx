import {Component,createContext,useContext,useEffect,useId,useRef} from "react";
import type {ReactNode} from "react";
import {Plus,X} from "lucide-react";
import {cardName,SYMBOLS} from "./types";
import type {Card} from "./types";
// Keep the original trigger through lazy editor loading and dialog replacements.
export const ModalOpener = createContext<HTMLElement | null>(null);
export class EditorBoundary extends Component<{children:ReactNode;onClose:()=>void},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  recover=()=>{if(this.state.failed) location.reload();};
  componentDidMount(){window.addEventListener('online',this.recover);}
  componentWillUnmount(){window.removeEventListener('online',this.recover);}
  render(){return this.state.failed ? <Modal title="Editor is unavailable offline." onClose={this.props.onClose}><p className="muted">Reconnect to reload the editor. Your table and saved hands are kept in this browser.</p><button className="primary-button" onClick={this.recover}>Reload editor</button></Modal> : this.props.children;}
}
export function PlayingCard({
  card,
  onClick,
  small,
  label,
  selected,
  disabled,
}: {
  card: Card | null;
  onClick?: () => void;
  small?: boolean;
  label?: string;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`playing-card ${card ? "" : "empty"} ${card && "hd".includes(card[1]) ? "red" : ""} ${small ? "small" : ""} ${selected ? "selected" : ""}`}
      aria-label={label || cardName(card)}
      aria-pressed={selected}
    >
      {card ? (
        <>
          <span className="card-corner">
            {card[0] === "T" ? "10" : card[0]}
            <span>{SYMBOLS[card[1]]}</span>
          </span>
          <span className="card-suit">{SYMBOLS[card[1]]}</span>
          <span className="card-bottom">
            {card[0] === "T" ? "10" : card[0]}
          </span>
        </>
      ) : (
        <Plus size={small ? 17 : 21} strokeWidth={1.2} />
      )}
    </button>
  );
}

export function Modal({
  title,
  eyebrow,
  children,
  onClose,
  wide,
  preventCancel,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  preventCancel?: () => boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useContext(ModalOpener);
  const opener = useRef(trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const titleId = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLButtonElement>('.modal-head button')?.focus({ preventScroll: true });
    return () => {
      d.close();
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "wide" : ""}`}
      onCancel={(e) => { e.preventDefault(); if (!preventCancel?.()) onClose(); }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby={titleId}
      onKeyDown={e => {
        if (e.key !== 'Tab') return;
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
          .filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length > 0 && getComputedStyle(item).visibility !== 'hidden');
        const first = items[0], last = items[items.length - 1];
        if (!first) { e.preventDefault(); return; }
        if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus();
        }
      }}
    >
      <div className="modal-inner">
        <header className="modal-head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

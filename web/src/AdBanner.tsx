import { useEffect, useRef } from "react";

export const ADSENSE_CLIENT_ID = "ca-pub-1349726962406037";

const slotKeys = {
  playbook: "VITE_ADSENSE_SLOT_PLAYBOOK",
  daily5: "VITE_ADSENSE_SLOT_DAILY5",
  sprint: "VITE_ADSENSE_SLOT_SPRINT",
} as const;

type Placement = keyof typeof slotKeys;
type SlotConfig = Readonly<Record<string, string | undefined>>;

export function resolveAdSlot(placement: Placement, slot?: string, config: SlotConfig = import.meta.env ?? {}) {
  return slot?.trim() || config[slotKeys[placement]]?.trim() || undefined;
}

type AdWindow = Window & { adsbygoogle?: Record<string, never>[] };

export function AdBanner({ placement, slot, className }: {
  placement: Placement;
  slot?: string;
  className?: string;
}) {
  const resolvedSlot = resolveAdSlot(placement, slot);
  const insRef = useRef<HTMLModElement>(null);
  const requestedIns = useRef<HTMLModElement>(null);

  useEffect(() => {
    const ins = insRef.current;
    if (!ins || requestedIns.current === ins || ins.dataset.adsbygoogleStatus !== undefined) return;
    requestedIns.current = ins;

    try {
      const adWindow = window as AdWindow;
      (adWindow.adsbygoogle = adWindow.adsbygoogle || []).push({});
    } catch {}
  }, [placement, resolvedSlot]);

  return (
    <aside className={className ? `ad-banner ${className}` : "ad-banner"} aria-label="Advertisement">
      <span className="ad-banner-label" aria-hidden="true">Advertisement</span>
      <ins
        key={`${placement}:${resolvedSlot ?? ""}`}
        ref={insRef}
        className="adsbygoogle"
        style={{ display: "block" }}
        data-ad-client={ADSENSE_CLIENT_ID}
        data-ad-format="auto"
        data-full-width-responsive="true"
        {...(resolvedSlot ? { "data-ad-slot": resolvedSlot } : {})}
      />
    </aside>
  );
}

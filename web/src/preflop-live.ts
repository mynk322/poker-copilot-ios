import { act, dealerForHeroPosition, foldToHero, heroSeat, newSeats, positionOf, startHand } from "./live";
import type { SessionHand } from "./luck";
import { comboToCards, normalizeSpot } from "./preflop";
import type { ExploitTendency, Position, RangeSpot, TableSize } from "./preflop";

function livePosition(size: TableSize, position: Position) {
  if (size === 2 && position === "SB") return "BTN/SB";
  if (size === 6 && position === "UTG") return "LJ";
  return position;
}

export function loadRangeHand(hand: string, input: RangeSpot, tendency: ExploitTendency, session?: SessionHand[]) {
  const spot = normalizeSpot(input);
  const config = { players: spot.size, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "CHIPS" };
  const dealer = dealerForHeroPosition(spot.size, livePosition(spot.size, spot.position));
  const seats = newSeats(config);
  if (spot.scenario === "open" && tendency !== "Balanced") {
    seats.forEach((seat, index) => { if (index !== heroSeat) seat.style = tendency; });
  }
  let live = startHand(config, dealer, comboToCards(hand), seats, 1, session);
  if (spot.scenario === "facing") {
    const opener = live.seats.findIndex((_, seat) => positionOf(live, seat) === livePosition(spot.size, spot.opener));
    if (tendency !== "Balanced") live.seats[opener].style = tendency;
    while (live.toAct !== null && live.toAct !== opener && live.toAct !== heroSeat) live = act(live, "fold");
    if (live.toAct === opener) live = act(live, "raise", config.bigBlind * 2.5);
  }
  return foldToHero(live);
}

import { journalMoney } from "./journal";
import type { PokerSession, SessionPlayer } from "./types";

export interface SettlementTransfer {
  from: SessionPlayer;
  to: SessionPlayer;
  cents: number;
}

type Balance = { player: SessionPlayer; cents: number };
const hostId = "settlement-host";
const hostName = "You";
const maxExactPlayers = 16;
const nameKey = (name: string) => name.trim().toLowerCase();

export function validSettlementPlayers(value: unknown, hostName: unknown): value is SessionPlayer[] {
  if (!Array.isArray(value)) return false;
  if (!value.length) return true;
  if (typeof hostName !== "string" || !hostName.trim() || hostName.length > 30) return false;
  const ids = new Set([hostId]);
  const names = new Set([nameKey(hostName)]);
  const validCents = (amount: unknown) =>
    typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0 && amount <= 100_000_000_000;

  return value.every((player: SessionPlayer | null) => {
    if (!player || typeof player.id !== "string" || !player.id || ids.has(player.id) ||
      typeof player.name !== "string" || !player.name.trim() || player.name.length > 30 ||
      names.has(nameKey(player.name)) || !validCents(player.buyInCents) || !player.buyInCents ||
      (player.rebuysCents !== undefined && !validCents(player.rebuysCents)) ||
      !validCents(player.cashOutCents)) return false;
    ids.add(player.id);
    names.add(nameKey(player.name));
    return true;
  });
}

function zeroSumGroups(balances: Balance[]) {
  const size = 1 << balances.length;
  const sums = new Float64Array(size);
  const counts = new Uint8Array(size);
  const parent = new Int8Array(size);
  for (let mask = 1; mask < size; mask++) {
    let bits = mask;
    const firstBit = bits & -bits;
    sums[mask] = sums[mask ^ firstBit] + balances[31 - Math.clz32(firstBit)].cents;
    let best = -1;
    // Each zero-sum prefix in an ordering ends one independent group.
    while (bits) {
      const bit = bits & -bits;
      if (counts[mask ^ bit] > best) {
        best = counts[mask ^ bit];
        parent[mask] = 31 - Math.clz32(bit);
      }
      bits ^= bit;
    }
    counts[mask] = best + Number(sums[mask] === 0);
  }
  const groups: Balance[][] = [];
  let group: Balance[] = [];
  for (let mask = size - 1; mask;) {
    const index = parent[mask];
    group.push(balances[index]);
    mask ^= 1 << index;
    if (sums[mask] === 0) {
      groups.push(group);
      group = [];
    }
  }
  return groups;
}

function settleGroup(group: Balance[], transfers: SettlementTransfer[]) {
  const debtors = group.filter((entry) => entry.cents < 0).map((entry) => ({ ...entry, cents: -entry.cents }));
  const creditors = group.filter((entry) => entry.cents > 0).map((entry) => ({ ...entry }));
  const order = (a: Balance, b: Balance) => b.cents - a.cents || a.player.id.localeCompare(b.player.id);
  while (debtors.length && creditors.length) {
    debtors.sort(order);
    creditors.sort(order);
    const [from] = debtors, [to] = creditors;
    const cents = Math.min(from.cents, to.cents);
    transfers.push({ from: from.player, to: to.player, cents });
    from.cents -= cents;
    to.cents -= cents;
    if (!from.cents) debtors.shift();
    if (!to.cents) creditors.shift();
  }
}

export function sessionSettlement(
  session: Pick<PokerSession, "buyInCents" | "rebuysCents" | "cashOutCents" | "settlementHostName" | "settlementPlayers">,
) {
  const players: SessionPlayer[] = [{
    id: hostId, name: session.settlementHostName?.trim() || hostName, buyInCents: session.buyInCents,
    rebuysCents: session.rebuysCents, cashOutCents: session.cashOutCents,
  }, ...(session.settlementPlayers ?? [])];
  let totalIn = 0, totalOut = 0;
  const balances = players.map((player) => {
    const paid = player.buyInCents + (player.rebuysCents ?? 0);
    totalIn += paid;
    totalOut += player.cashOutCents;
    return { player, cents: player.cashOutCents - paid };
  });
  const outstanding = balances.filter(({ cents }) => cents !== 0)
    .sort((a, b) => a.player.id.localeCompare(b.player.id));
  const difference = totalOut - totalIn;
  const minimum = outstanding.length <= maxExactPlayers;
  const transfers: SettlementTransfer[] = [];
  if (difference === 0) {
    const groups = minimum ? zeroSumGroups(outstanding) : [outstanding];
    groups.forEach((group) => settleGroup(group, transfers));
  }
  return { balances, totalIn, totalOut, difference, transfers, minimum };
}

export type SessionSettlement = ReturnType<typeof sessionSettlement>;

export function settlementLines(settlement: SessionSettlement, currency: string) {
  if (settlement.difference) return [];
  if (!settlement.transfers.length) return ["No transfers needed."];
  return settlement.transfers.map(({ from, to, cents }) => `${from.name} pays ${to.name} ${journalMoney(currency, cents)}`);
}

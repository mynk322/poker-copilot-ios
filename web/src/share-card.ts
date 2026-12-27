import { BOARD_COUNT, STREETS, SYMBOLS, money } from './types';
import type { TableState } from './types';
import { recapHome, recapLeakLabel, recapStats } from './session-recap';
import type { SessionRecap } from './session-recap';

// Native canvas avoids external services, image uploads, and DOM screenshot dependencies.
export async function handCard(table: TableState): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser cannot create a hand card. Share the link instead.');
  const text = (value: string, x: number, y: number, font = '26px "DM Sans", sans-serif', color = '#f7f5ee') => {
    ctx.font = font; ctx.fillStyle = color; ctx.fillText(value, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, color: string, radius = 20) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill();
  };
  const card = (c: string, x: number, y: number, w = 126, h = 172) => {
    box(x, y, w, h, '#fffefa', 12);
    const red = 'hd'.includes(c[1]), color = red ? '#ab4943' : '#203f33';
    text(c[0] === 'T' ? '10' : c[0], x + 13, y + 43, '36px "DM Sans", sans-serif', color);
    text(SYMBOLS[c[1]], x + w / 2 - 22, y + h - 31, '64px Georgia, serif', color);
  };
  box(0, 0, 1200, 1200, '#f7f5ee', 0);
  box(40, 40, 1120, 1120, '#174b3d', 32);
  text('♠ river.', 100, 144, '76px "Instrument Serif", Georgia, serif');
  text('A LITTLE POKER. A BETTER INSTINCT.', 100, 206, '19px "DM Sans", sans-serif', '#d0bb8e');
  text('What would you do?', 100, 325, '86px "Instrument Serif", Georgia, serif');
  text(`${STREETS[table.street].toUpperCase()}  ·  ${table.players.length + 1} PLAYERS  ·  ${money(table, table.smallBlind)} / ${money(table, table.bigBlind)}`, 100, 386, '22px "DM Sans", sans-serif', '#d0bb8e');
  text('YOUR HAND', 100, 458, '19px "DM Sans", sans-serif', '#d0bb8e');
  table.hero.forEach((c, i) => c && card(c, 100 + i * 145, 480));
  text('THE BOARD', 450, 458, '19px "DM Sans", sans-serif', '#d0bb8e');
  if (table.street === 0) text('No community cards yet', 450, 565, '27px "DM Sans", sans-serif');
  table.board.slice(0, BOARD_COUNT[table.street]).forEach((c, i) => c && card(c, 450 + i * 124, 480, 110, 172));
  [['POT', table.pot], ['TO CALL', table.toCall], ['STACK', table.stack]].forEach(([label, value], i) => {
    text(String(label), 100 + i * 340, 735, '19px "DM Sans", sans-serif', '#d0bb8e');
    text(money(table, Number(value)), 100 + i * 340, 806, '48px "DM Sans", sans-serif');
  });
  ['FOLD', table.toCall ? 'CALL' : 'CHECK', table.toCall ? 'RAISE' : 'BET'].forEach((label, i) => {
    box(100 + i * 340, 867, 310, 88, '#2a5a4a', 15);
    text(label, 136 + i * 340, 922, '25px "DM Sans", sans-serif', '#fffefa');
  });
  text('Pick your play. Then see River’s take.', 100, 1038, '30px "Instrument Serif", Georgia, serif');
  text('Open the accompanying link to play this exact spot.', 100, 1090, '20px "DM Sans", sans-serif', '#d0bb8e');
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create the image. Try sharing the link.')), 'image/png'));
}

export function downloadCard(blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = 'river-what-would-you-do.png'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function sessionCard(recap: SessionRecap): Promise<Blob> {
  await Promise.allSettled([
    document.fonts.load('68px "Instrument Serif"'),
    document.fonts.load('700 28px "DM Sans"'),
  ]);
  const stats = recapStats(recap);
  const extraHeight = Math.max(0, Math.ceil(stats.length / 2) - 3) * 80;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = (recap.keyHand ? 1180 : 1010) + extraHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create the recap image.');
  const tokens = getComputedStyle(document.documentElement);
  const color = (name: string) => tokens.getPropertyValue(name).trim();
  const ivory = color('--bg'), paper = color('--surface'), ink = color('--text');
  const green = color('--accent'), gold = color('--gold'), muted = color('--text-muted');
  const text = (value: string, x: number, y: number, size: number, fill: string,
    font = 'DM Sans, sans-serif', maxWidth = 832) => {
    ctx.font = `${size}px ${font}`;
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y, maxWidth);
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, radius: number) => {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill();
  };
  const serif = 'Instrument Serif, Georgia, serif';
  box(0, 0, 960, canvas.height, ivory, 0);
  text('♠ river.', 48, 100, 63, green, serif);
  ctx.textAlign = 'right';
  text('SESSION RECAP', 912, 94, 24, green);
  ctx.textAlign = 'left';
  box(48, 130, 864, 3, gold, 1);
  text(recap.stakes.toUpperCase(), 48, 190, 24, green);
  text(recap.title, 48, 270, 68, ink, serif);
  text(recap.date, 48, 316, 28, muted);
  box(48, 356, 864, 440 + extraHeight, paper, 28);
  text('NET P&L', 80, 406, 24, muted);
  text(recap.netLabel, 80, 508, 94, recap.negative ? color('--red') : green, serif, 800);
  box(80, 530, 800, 2, color('--border'), 1);
  stats.forEach(([label, value], i) => {
    const x = 80 + (i % 2) * 410, y = 574 + Math.floor(i / 2) * 80;
    text(label.toUpperCase(), x, y, 20, muted);
    text(value, x, y + 35, 29, ink, undefined, 380);
  });
  box(48, 820 + extraHeight, 864, 98, paper, 22);
  text('TOP LEAK PATCHED', 80, 857 + extraHeight, 20, muted);
  text(recapLeakLabel(recap), 80, 891 + extraHeight, 28, ink, undefined, 800);
  if (recap.keyHand) {
    box(48, 942 + extraHeight, 864, 146, green, 28);
    recap.keyHand.table.hero.forEach((card, i) => {
      if (!card) return;
      const x = 80 + i * 90;
      box(x, 963 + extraHeight, 76, 104, paper, 8);
      text(`${card[0] === 'T' ? '10' : card[0]}${SYMBOLS[card[1]]}`, x + 9, 1022 + extraHeight, 26,
        'hd'.includes(card[1]) ? color('--red') : green);
    });
    ctx.textAlign = 'right';
    text(recap.url ? 'PLAYABLE KEY HAND' : 'BIGGEST-POT HAND', 880, 1023 + extraHeight, 24, gold, undefined, 610);
    ctx.textAlign = 'left';
  }
  text(recapHome, 48, canvas.height - 42, 25, green);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob)
    : reject(new Error('Could not create the recap image.')), 'image/png'));
}

export async function settlementCard(recap: SessionRecap, transfers: string[], topHand: string): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 460 + transfers.length * 44;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create the settlement image.');
  const tokens = getComputedStyle(document.documentElement);
  const color = (name: string) => tokens.getPropertyValue(name).trim();
  const text = (value: string, y: number, size: number, fill: string, serif = false) => {
    ctx.font = `${size}px ${serif ? 'Instrument Serif, Georgia, serif' : 'DM Sans, sans-serif'}`;
    ctx.fillStyle = fill;
    ctx.fillText(value, 48, y, 864);
  };
  const green = color('--accent'), ink = color('--text'), muted = color('--text-muted');
  ctx.fillStyle = color('--bg');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  text('♠ river.  ·  Night Settlement + Top Hand Recap', 79, 45, green, true);
  ctx.fillStyle = color('--gold');
  ctx.fillRect(48, 108, 864, 3);
  text(recap.title, 180, 62, ink, true);
  text(`${recap.date} · ${recap.stakes}`, 225, 28, muted);
  text('WHO OWES WHOM', 281, 22, green);
  transfers.forEach((transfer, i) => text(transfer, 328 + i * 44, 33, ink));
  const bottom = transfers.length * 44;
  text('TOP HAND · BIGGEST LINKED POT', 331 + bottom, 22, green);
  text(topHand, 377 + bottom, 36, ink);
  text(recapHome, 430 + bottom, 26, green);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob)
    : reject(new Error('Could not create the settlement image.')), 'image/png'));
}

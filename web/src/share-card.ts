import { BOARD_COUNT, STREETS, SYMBOLS, money } from './types';
import type { TableState } from './types';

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
    box(100 + i * 340, 867, 310, 88, i === 2 ? '#c3a567' : '#2a5a4a', 15);
    text(label, 136 + i * 340, 922, '25px "DM Sans", sans-serif', i === 2 ? '#173d30' : '#fffefa');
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

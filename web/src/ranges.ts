export interface WeightedCombo { a: number; b: number; weight: number }
const ranks = '23456789TJQKA';
const encode = (c: string) => ranks.indexOf(c[0]) * 4 + 'shcd'.indexOf(c[1]);
const key = (a: number, b: number) => `${Math.min(a,b)}:${Math.max(a,b)}`;
/** Common study notation: QQ+, AJs+, AKo, AsKh, optional :0.5 combo weights. */
export function parseRange(text: string): WeightedCombo[] {
  const result = new Map<string, WeightedCombo>();
  if (!text.trim() || text.length > 4000) throw new Error('Enter a range of at most 4,000 characters, e.g. QQ+, AKs, AKo, A5s:0.5.');
  for (const token of text.trim().split(/[\s,]+/)) {
    const [raw, weightText, extra] = token.split(':');
    const weight = weightText === undefined ? 1 : Number(weightText);
    if (extra !== undefined || !Number.isFinite(weight) || weight < 0 || weight > 1 || weightText === '') throw new Error(`Invalid range weight in ${token}; use 0 to 1.`);
    if (raw === '*') {
      for(let a=0;a<52;a++) for(let b=a+1;b<52;b++) result.set(key(a,b),{a,b,weight});
      continue;
    }
    if (raw.includes('-')) {
      const ends=raw.split('-');
      if(ends.length!==2 || !ends.every(x=>/^[2-9TJQKA]{2}[so]?$/.test(x))) throw new Error(`Invalid range interval ${token}.`);
      const [start,end]=ends; const pair=start[0]===start[1] && end[0]===end[1];
      if(!pair && (start[0]!==end[0] || start[2]!==end[2])) throw new Error(`Range intervals must share a high rank and suit type: ${token}.`);
      const first=ranks.indexOf(start[pair?0:1]), last=ranks.indexOf(end[pair?0:1]);
      for(let r=Math.min(first,last);r<=Math.max(first,last);r++) {
        const cls=pair ? ranks[r]+ranks[r] : start[0]+ranks[r]+(start[2] || '');
        for(const c of parseRange(`${cls}:${weight}`)) result.set(key(c.a,c.b),c);
      }
      continue;
    }
    if (/^[2-9TJQKA][shcd][2-9TJQKA][shcd]$/.test(raw)) {
      const a=encode(raw.slice(0,2)), b=encode(raw.slice(2));
      if(a===b) throw new Error(`Duplicate card in ${token}.`);
      result.set(key(a,b),{a:Math.min(a,b),b:Math.max(a,b),weight});
      continue;
    }
    const match = /^([2-9TJQKA])([2-9TJQKA])([so]?)(\+?)$/.exec(raw);
    if (!match) throw new Error(`Invalid range ${token}; use QQ+, AKs, AKo or AsKh.`);
    const hi=ranks.indexOf(match[1]), lo=ranks.indexOf(match[2]), suited=match[3], plus=!!match[4];
    if(hi<lo || (hi===lo && suited)) throw new Error(`Invalid hand class ${token}.`);
    for(let a=0;a<52;a++) for(let b=a+1;b<52;b++) {
      const h=Math.max(a>>2,b>>2), l=Math.min(a>>2,b>>2), same=a%4===b%4;
      const matches = hi===lo ? h===l && (plus ? h>=hi : h===hi) : h===hi && (plus ? l>=lo && l<hi : l===lo) && (!suited || (suited==='s')===same);
      if(matches) result.set(key(a,b),{a,b,weight});
    }
  }
  const combos=[...result.values()].filter(c=>c.weight>0);
  if(!combos.length) throw new Error('The range has no weighted hands.');
  return combos;
}

import React, { useMemo } from 'react';

const GRIDS: Record<string, string[]> = {
  rock: [
    '........................................',
    '........................................',
    '........................................',
    '........................................',
    '...............kkkkkkkkkk...............',
    'kkkkkkkkkkkkk.khhhhhhhhhSk..............',
    'LLLLLLLLLLCCCkkSSSSSSSSSSSkkkk..........',
    'LLLLLLLLLLCCCSSSSSSSSSSSSSSSSSk.........',
    'BBBBBBBBBBCCCShhhhhhhSsSSSSSSSk.........',
    'BBBDDBBBBBCCCSSSSSSSSSsssssssk..........',
    'BBBDDBBBBBCCCSSSSSSSSSsSSSSSSSk.........',
    'BBBBBBBBBBCCCSSSSSSSSSsSSSSSSSk.........',
    'BBBBBBBDDBCCCSSSSSSSSSsssssssk..........',
    'BBBBBBBDDBCCCSSSSSSSSSsSSSSSSSk.........',
    'BBBBBBBBBBCCCSSSSSSSSSsSSSSSSSk.........',
    'DDDDDDDDDDCCCSSSSSSSSSsssssssk..........',
    'DDDDDDDDDDCCCSSSSSSSSSsSSSSSSSk.........',
    'DDDDDDDDDDCCCssssssssssSSSSSSSk.........',
    'kkkkkkkkkkkkkssssssssssssssssk..........',
    '.............kkkkkkkkkkkkkkkk...........',
    '........................................',
    '........................................',
  ],
  paper: [
    '...................kkkk.................',
    '..................khhhSk................',
    '................kkkSSSSk................',
    '...............khhhSSSSk................',
    '...............kSSSSkkk.................',
    'kkkkkkkkkkkkkkkkSSSSkkkkkkkkkkkkkkk.....',
    'LLLLLLLLLLCCCSSSSSSSSSSSSSSSSSSSSSSk....',
    'LLLLLLLLLLCCCShhhhhhhhSSsssssssssssk....',
    'BBBBBBBBBBCCCSSSSSSSSSSSSkkkkkkkkkkkk...',
    'BBBDDBBBBBCCCSSSSSSSSSSSSSSSSSSSSSSSSk..',
    'BBBDDBBBBBCCCSSSSSSSSSSSsssssssssssssk..',
    'BBBBBBBBBBCCCSSSSSSSSSSSSkkkkkkkkkkkk...',
    'BBBBBBBDDBCCCSSSSSSSSSSSSSSSSSSSSSSSk...',
    'BBBBBBBDDBCCCSSSSSSSSSSSssssssssssssk...',
    'BBBBBBBBBBCCCSSSSSSSSSSSSkkkkkkkkkkk....',
    'DDDDDDDDDDCCCSSSSSSSSSSSSSSSSSSSSk......',
    'DDDDDDDDDDCCCssssssssssSsssssssssk......',
    'DDDDDDDDDDCCCssssssssssSSkkkkkkkk.......',
    'kkkkkkkkkkkkkkkkkkkkkkkkk...............',
    '........................................',
    '........................................',
    '........................................',
  ],
  scissors: [
    '........................................',
    '...................................kkk..',
    '...............................kkkkhhhk.',
    '...........................kkkkhhhhSSSk.',
    '.............kkkkkkkkkkkkkkhhhhSSSSsssk.',
    'kkkkkkkkkkkkkhhhhhhhhhhhhhhSSSSsssskkk..',
    'LLLLLLLLLLCCCSSSSSSSSSSSSSSsssskkkk.....',
    'LLLLLLLLLLCCCSSSSSSSSSSsssskkkk.........',
    'BBBBBBBBBBCCCShhhhhhhSSkkkk.............',
    'BBBDDBBBBBCCCSSSSSSSSSSSSSSkkkk.........',
    'BBBDDBBBBBCCCSSSSSSSSSSSSSSSSSSkkkk.....',
    'BBBBBBBBBBCCCSSSSSSSSSSssssSSSSSSSSkkk..',
    'BBBBBBBDDBCCCSSSSSSSSSSSSSSssssSSSSSSSk.',
    'BBBBBBBDDBCCCSSSSSSSSSsSSSSkkkkssssSSSk.',
    'BBBBBBBBBBCCCSSSSSSSSSsSSSSSSSkkkkksssk.',
    'DDDDDDDDDDCCCSSSSSSSSSssssssssk....kkk..',
    'DDDDDDDDDDCCCSSSSSSSSSsSSSSSSk..........',
    'DDDDDDDDDDCCCssssssssssSSSSSSk..........',
    'kkkkkkkkkkkkkssssssssssssssssk..........',
    '.............kkkkkkkkkkkkkkkk...........',
    '........................................',
    '........................................',
  ],
};

const SKIN: Record<string, string> = { k: '#2b1d16', S: '#d6a070', s: '#b27c52', h: '#ecc096' };

const hexRgb = (hex: string): [number, number, number] => {
  const h = String(hex || '').replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(v, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [134, 111, 234];
};

const mix = (rgb: [number, number, number], to: [number, number, number], f: number) =>
  `rgb(${rgb.map((c, i) => Math.round(c + (to[i] - c) * f)).join(',')})`;

interface RunItem {
  x: number;
  y: number;
  n: number;
  ch: string;
}

const runsOf = (rows: string[]): RunItem[] => {
  const out: RunItem[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.') {
        x += 1;
        continue;
      }
      let n = 1;
      while (x + n < row.length && row[x + n] === ch) n += 1;
      out.push({ x, y, n, ch });
      x += n;
    }
  });
  return out;
};

const RUNS: Record<string, RunItem[]> = {
  rock: runsOf(GRIDS.rock),
  paper: runsOf(GRIDS.paper),
  scissors: runsOf(GRIDS.scissors),
};

export const Hand: React.FC<{
  shape?: 'rock' | 'paper' | 'scissors' | string;
  sleeve?: string;
  mirror?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ shape = 'rock', sleeve = '#866fea', mirror = false, className = '', style }) => {
  const pal = useMemo(() => {
    const rgb = hexRgb(sleeve);
    return {
      ...SKIN,
      B: `rgb(${rgb.join(',')})`,
      L: mix(rgb, [255, 255, 255], 0.22),
      D: mix(rgb, [0, 0, 0], 0.28),
      C: mix(rgb, [0, 0, 0], 0.46),
    } as Record<string, string>;
  }, [sleeve]);

  const runs = RUNS[shape] || RUNS.rock;
  return (
    <svg
      viewBox="0 0 40 22"
      className={className}
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ overflow: 'visible', display: 'block', ...style }}
    >
      <g transform={mirror ? 'matrix(-1 0 0 1 40 0)' : undefined}>
        {runs.map((r) => (
          <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.n} height={1} fill={pal[r.ch]} />
        ))}
      </g>
    </svg>
  );
};

export default Hand;

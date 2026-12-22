import React from 'react';

/* 16×14 Pixel-Art Mole ('idle' | 'dizzy') & 12×12 Pixel-Art Hammer (exact 1:1 from 04_moles/code/Mole.js) */
const PAL: Record<string, string> = {
  D: '#3b2414',
  B: '#7a4a2a',
  L: '#9c6a3f',
  F: '#e2bf93',
  E: '#141414',
  W: '#ffffff',
  N: '#e86a9a',
  H: '#efb0a8',
  R: '#f08f8f',
};

const BASE = [
  '......DDDD......',
  '....DDBBBBDD....',
  '...DBBLLLLBBD...',
  '..DBBLLLLLLBBD..',
  '..DBLLLLLLLLBD..',
  '.DBLLEWLLEWLLBD.',
  '.DBLLEELLEELLBD.',
  '.DBLFFFFFFFFLBD.',
  '.DBFFFFNNFFFFBD.',
  '.DBFFFFNNFFFFBD.',
  '.DBBFFFFFFFFBBD.',
  'DHHBBFFFFFFBBHHD',
  'DHHHBBBBBBBBHHHD',
  '.DDDBBBBBBBBDDD.',
];
const DIZZY = BASE.slice();
DIZZY[5] = '.DBLLLLLLLLLLBD.';
DIZZY[6] = '.DBLEELLLLEELBD.';
DIZZY[7] = '.DBRFFFFFFFFRBD.';

type Run = { x: number; y: number; w: number; c: string };
function buildRuns(rows: string[], palette: Record<string, string>): Run[] {
  const out: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w += 1;
      if (c !== '.' && palette[c]) out.push({ x, y, w, c: palette[c] });
      x += w;
    }
  });
  return out;
}

const MOLE_RUNS = { idle: buildRuns(BASE, PAL), dizzy: buildRuns(DIZZY, PAL) };

const HAMMER = [
  '..DDDDDDD...',
  '.DSSSSSSSD..',
  '.DSGGGGGSD..',
  '.DSSSSSSSD..',
  '..DDDHDDD...',
  '.....HH.....',
  '.....HH.....',
  '.....HH.....',
  '.....HH.....',
  '.....HH.....',
  '.....HH.....',
  '.....DD.....',
];
const HPAL: Record<string, string> = { D: '#1f1f22', S: '#a1a1aa', G: '#d4d4d8', H: '#8b5a2b' };
const HAMMER_RUNS = buildRuns(HAMMER, HPAL);

export const MoleSvg: React.FC<{ mood?: 'idle' | 'dizzy'; className?: string }> = ({ mood = 'idle', className = '' }) => (
  <svg viewBox="0 0 16 14" className={className} shapeRendering="crispEdges" aria-hidden="true">
    {(MOLE_RUNS[mood] || MOLE_RUNS.idle).map((r, i) => (
      <rect key={i} x={r.x} y={r.y} width={r.w} height={1.02} fill={r.c} />
    ))}
  </svg>
);

export const HammerSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
    {HAMMER_RUNS.map((r, i) => (
      <rect key={i} x={r.x} y={r.y} width={r.w} height={1.02} fill={r.c} />
    ))}
  </svg>
);

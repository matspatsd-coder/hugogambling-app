import React from 'react';

const PAL: Record<string, string> = {
  K: '#141519',
  D: '#373b44',
  M: '#626975',
  L: '#969eaa',
  H: '#d6dce4',
  W: '#84522a',
  w: '#583419',
  Y: '#d6aa48',
  R: '#282b32',
};

const ART = [
  '......KK............',
  '.....KDLK........KK.',
  '....KDDDKKKKKKKKKDDK',
  '...KDLLLHHHHHHHHHHHK',
  '..KDKMLMLKMMMMMMMMMK',
  '..KDKMLMLKDDDDDDDDDK',
  '..KDKMLMLKKKKKKKKKKK',
  '..KDDKKKKDRRRRRK....',
  '..KWWDKDK.KKKKK.....',
  '.KWYWWK.KD..........',
  '.KwWWWK.KK..........',
  'KwWWWK.KK...........',
  'KwwWK...............',
  'KKKK................',
];

const inHammer = (x: number, y: number) => y <= 1 && x >= 4 && x <= 8;
const inCyl = (x: number, y: number) => y >= 4 && y <= 6 && x >= 4 && x <= 8;

interface RunRect {
  x: number;
  y: number;
  w: number;
  fill: string;
}

const runs = (pick: (x: number, y: number) => boolean): RunRect[] => {
  const out: RunRect[] = [];
  ART.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || !pick(x, y)) {
        x += 1;
        continue;
      }
      let x2 = x + 1;
      while (x2 < row.length && row[x2] === ch && pick(x2, y)) x2 += 1;
      out.push({ x, y, w: x2 - x, fill: PAL[ch] });
      x = x2;
    }
  });
  return out;
};

const FRAME = runs((x, y) => !inHammer(x, y) && !inCyl(x, y));
const HAMMER = runs(inHammer);
const CYL = runs(inCyl);

export const Revolver = React.memo<{
  px?: number;
  mirror?: boolean;
  state?: string;
}>(({ px = 6, mirror = false, state = 'idle' }) => (
  <div
    className={`gc-rev gc-rev--${state}`}
    style={{
      width: 20 * px,
      height: 14 * px,
      transform: mirror ? 'scaleX(-1)' : undefined,
    }}
  >
    <svg
      viewBox="0 0 20 14"
      width={20 * px}
      height={14 * px}
      shapeRendering="crispEdges"
      className="gc-rev__svg"
    >
      <g className="gc-rev__hammer">
        {HAMMER.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height="1" fill={r.fill} />
        ))}
      </g>
      <g>
        {FRAME.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height="1" fill={r.fill} />
        ))}
      </g>
      <g className="gc-rev__cyl">
        {CYL.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height="1" fill={r.fill} />
        ))}
      </g>
      <rect className="gc-rev__glint" x="4" y="4" width="1" height="3" fill="#e9eef5" opacity="0" />
    </svg>
    <div className="gc-rev__flash" />
    <div className="gc-rev__smoke" />
  </div>
));

export default Revolver;

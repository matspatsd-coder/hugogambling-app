import React, { useEffect, useState } from 'react';
import { Revolver } from './Revolver';
import './pixel.css';

export const PIXEL_SKINS: Record<string, string> = {
  default: '/assets/dl/sprites/skins/default.png',
  'bot-scarecrow': '/assets/dl/sprites/skins/bot-scarecrow.png',
  'bot-mummy': '/assets/dl/sprites/skins/bot-mummy.png',
  'bot-vampire': '/assets/dl/sprites/skins/bot-vampire.png',
  'bot-ghoul': '/assets/dl/sprites/skins/bot-ghoul.png',
};

export const PIXEL_UI = {
  floor: '/assets/dl/sprites/ui/floor.png',
};

export const UV: Record<string, [number, number]> = {
  head: [8, 8],
  hat: [40, 8],
  body: [20, 20],
  jacket: [20, 36],
  armR: [44, 20],
  sleeveR: [44, 36],
  armL: [36, 52],
  sleeveL: [52, 52],
  legR: [4, 20],
  pantR: [4, 36],
  legL: [20, 52],
  pantL: [4, 52],
};

const OVER: Record<string, string> = {
  head: 'hat',
  body: 'jacket',
  armR: 'sleeveR',
  armL: 'sleeveL',
  legR: 'pantR',
  legL: 'pantL',
};

export type PartName = 'head' | 'body' | 'armR' | 'armL' | 'legR' | 'legL';

export const partBox = (name: string, slim = false) => {
  const armW = slim ? 3 : 4;
  switch (name) {
    case 'head':
      return { x: 4, y: 0, w: 8, h: 8 };
    case 'body':
      return { x: 4, y: 8, w: 8, h: 12 };
    case 'armR':
      return { x: slim ? 1 : 0, y: 8, w: armW, h: 12 };
    case 'armL':
      return { x: 12, y: 8, w: armW, h: 12 };
    case 'legR':
      return { x: 4, y: 20, w: 4, h: 12 };
    case 'legL':
      return { x: 8, y: 20, w: 4, h: 12 };
    default:
      return { x: 0, y: 0, w: 0, h: 0 };
  }
};

interface SkinInfo {
  url: string;
  h: number;
}

const skinInfo = new Map<string, SkinInfo>();

export const useSkin = (url?: string): SkinInfo => {
  const src = url || PIXEL_SKINS.default;
  const [info, setInfo] = useState<SkinInfo>(() => skinInfo.get(src) || { url: src, h: 64 });
  useEffect(() => {
    const known = skinInfo.get(src);
    if (known) {
      setInfo(known);
      return undefined;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ok = img.naturalWidth === 64 && (img.naturalHeight === 64 || img.naturalHeight === 32);
      const v: SkinInfo = ok
        ? { url: src, h: img.naturalHeight === 32 ? 32 : 64 }
        : { url: PIXEL_SKINS.default, h: 64 };
      skinInfo.set(src, v);
      if (alive) setInfo(v);
    };
    img.onerror = () => {
      const v: SkinInfo = { url: PIXEL_SKINS.default, h: 64 };
      skinInfo.set(src, v);
      if (alive) setInfo(v);
    };
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src]);
  return info;
};

const layerStyle = (
  url: string,
  [u, v]: [number, number],
  sheetH: number,
  px: number,
  mirror: boolean
): React.CSSProperties => ({
  backgroundImage: `url("${url}")`,
  backgroundSize: `${64 * px}px ${sheetH * px}px`,
  backgroundPosition: `${-u * px}px ${-v * px}px`,
  ...(mirror ? { transform: 'scaleX(-1)' } : {}),
});

export const PartLayers: React.FC<{ name: string; px: number; skin: SkinInfo }> = ({
  name,
  px,
  skin,
}) => {
  const legacy = skin.h === 32;
  const mirrorOf = legacy && name === 'armL' ? 'armR' : legacy && name === 'legL' ? 'legR' : null;
  const showOverlay = name === 'head' || !legacy;
  return (
    <>
      <div
        className="gc__layer"
        style={layerStyle(skin.url, UV[mirrorOf || name], skin.h, px, Boolean(mirrorOf))}
      />
      {showOverlay && (
        <div
          className="gc__layer"
          style={layerStyle(skin.url, UV[OVER[name]], skin.h, px, false)}
        />
      )}
    </>
  );
};

const Part: React.FC<{
  name: string;
  px: number;
  skin: SkinInfo;
  slim?: boolean;
  extraClass?: string;
  hidden?: boolean;
  children?: React.ReactNode;
}> = ({ name, px, skin, slim = false, extraClass = '', hidden = false, children }) => {
  const b = partBox(name, slim);
  return (
    <div
      className={`gc__part gc__part--${name} ${extraClass} ${hidden ? 'gc__part--gone' : ''}`}
      style={{ left: b.x * px, top: b.y * px, width: b.w * px, height: b.h * px }}
    >
      {!hidden && <PartLayers name={name} px={px} skin={skin} />}
      {children}
    </div>
  );
};

const Held: React.FC<{
  side: 'A' | 'B';
  armW: number;
  px: number;
  gun: boolean;
  gunState: string;
}> = ({ side, armW, px, gun, gunState }) => {
  if (!gun) return null;
  const gx = side === 'A' ? 3.5 : 20 - 3.5;
  const gy = 9.5;
  return (
    <div
      className="gc__gun"
      style={{
        left: (armW / 2 - gx) * px,
        top: (11 - gy) * px,
        width: 20 * px,
        height: 14 * px,
        transformOrigin: `${gx * px}px ${gy * px}px`,
        transform: `rotate(${side === 'A' ? 90 : -90}deg)`,
      }}
    >
      <Revolver px={px} mirror={side === 'B'} state={gunState} />
    </div>
  );
};

export const Character = React.memo<{
  skin?: string;
  slim?: boolean;
  px?: number;
  side?: 'A' | 'B';
  pose?: string;
  poseKey?: string;
  hidden?: string[] | null;
  gun?: boolean;
  gunState?: string;
  className?: string;
  style?: React.CSSProperties;
}>(({
  skin,
  slim = false,
  px = 6,
  side = 'A',
  pose = 'idle',
  poseKey = 'idle',
  hidden = null,
  gun = false,
  gunState = 'idle',
  className = '',
  style,
}) => {
  const info = useSkin(skin);
  const armW = slim ? 3 : 4;
  const front = side === 'A' ? 'armL' : 'armR';
  const back = front === 'armL' ? 'armR' : 'armL';
  const gone = new Set(hidden || []);
  const stump = (name: string) =>
    gone.has(name) ? <div className={`gc__stump gc__stump--${name}`} /> : null;

  const arm = (name: string) => (
    <Part
      key={name}
      name={name}
      px={px}
      skin={info}
      slim={slim}
      hidden={gone.has(name)}
      extraClass={`gc__arm ${name === front ? 'gc__arm--front' : 'gc__arm--back'}`}
    >
      {name === front && !gone.has(name) && (
        <Held side={side} armW={armW} px={px} gun={gun} gunState={gunState} />
      )}
    </Part>
  );

  return (
    <div
      className={`gc gc--${side} gc--${pose} ${gun ? 'gc--gun' : ''} ${className}`}
      style={{ '--px': `${px}px`, ...style } as React.CSSProperties}
      aria-hidden="true"
    >
      <div className="gc__shadow" />
      <div className="gc__rig" key={poseKey}>
        <Part
          name="legR"
          px={px}
          skin={info}
          hidden={gone.has('legR')}
          extraClass="gc__leg gc__leg--r"
        />
        <Part
          name="legL"
          px={px}
          skin={info}
          hidden={gone.has('legL')}
          extraClass="gc__leg gc__leg--l"
        />
        <div className="gc__upper">
          {arm(back)}
          <Part name="body" px={px} skin={info}>
            {stump('armR')}
            {stump('armL')}
            {stump('legR')}
            {stump('legL')}
            {stump('head')}
          </Part>
          <Part
            name="head"
            px={px}
            skin={info}
            hidden={gone.has('head')}
            extraClass="gc__head"
          />
          {arm(front)}
        </div>
      </div>
    </div>
  );
});

export const LimbPart: React.FC<{
  skin?: string;
  slim?: boolean;
  px: number;
  part: string;
  side?: 'A' | 'B';
  gun?: boolean;
}> = ({ skin, slim = false, px, part, side = 'A', gun = false }) => {
  const info = useSkin(skin);
  const b = partBox(part, slim);
  const front = side === 'A' ? 'armL' : 'armR';
  return (
    <div
      className={`gc gc--${side} gc-limb`}
      style={{ '--px': `${px}px`, width: b.w * px, height: b.h * px } as React.CSSProperties}
    >
      <div className="gc__part" style={{ left: 0, top: 0, width: b.w * px, height: b.h * px }}>
        <PartLayers name={part} px={px} skin={info} />
        {part === front && <Held side={side} armW={b.w} px={px} gun={gun} gunState="idle" />}
        <div className={`gc__wound gc__wound--${part}`} />
      </div>
    </div>
  );
};

export const HeadAvatar: React.FC<{
  skin?: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ skin, size = 32, className = '', style }) => {
  const info = useSkin(skin);
  const px = size / 8;
  return (
    <div
      className={`rr-head-avatar ${className}`}
      style={{ width: size, height: size, position: 'relative', overflow: 'hidden', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <div className="gc__layer" style={layerStyle(info.url, UV.head, info.h, px, false)} />
      <div className="gc__layer" style={layerStyle(info.url, UV.hat, info.h, px, false)} />
    </div>
  );
};

export default Character;

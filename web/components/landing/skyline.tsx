import { cn } from "@/lib/utils";

// Lahore at dusk, drawn from simple shapes: city blocks, a three-domed mosque with four minarets,
// and a tall tapering monument tower. Two layers (far and near) give depth.
const FAR = [
  [0, 150, 60], [55, 135, 45], [95, 158, 70], [160, 128, 40], [195, 146, 55], [700, 140, 50], [745, 120, 38],
  [780, 150, 64], [840, 132, 44], [1100, 138, 52], [1150, 118, 36], [1182, 148, 70], [1250, 130, 48],
  [1295, 152, 60], [1350, 126, 40], [1385, 144, 60],
] as const;
const NEAR = [
  [0, 178, 70], [62, 166, 48], [104, 184, 60], [160, 170, 52], [210, 182, 70], [660, 176, 54], [710, 162, 40],
  [746, 180, 66], [808, 168, 46], [850, 184, 62], [1080, 172, 50], [1126, 160, 42], [1164, 182, 64],
  [1224, 168, 48], [1268, 186, 70], [1334, 170, 46], [1376, 180, 64],
] as const;
const WINDOWS = [
  [20, 188], [36, 196], [78, 178], [118, 192], [176, 182], [226, 192], [676, 186], [724, 174], [762, 190],
  [822, 178], [868, 194], [1096, 184], [1140, 172], [1180, 192], [1240, 180], [1286, 196], [1350, 182], [1394, 190],
] as const;

function Minaret({ x, top, w = 9 }: { x: number; top: number; w?: number }) {
  return (
    <g>
      <rect x={x} y={top} width={w} height={220 - top} />
      <rect x={x - 2} y={top + 18} width={w + 4} height={3} />
      <path d={`M${x - 2} ${top} h${w + 4} l-1.5 -4 h${-(w + 1)} Z`} />
      <path d={`M${x - 1} ${top - 4} Q${x + w / 2} ${top - 16} ${x + w + 1} ${top - 4} Z`} />
      <rect x={x + w / 2 - 0.6} y={top - 22} width={1.2} height={7} />
    </g>
  );
}

function Dome({ cx, base, r }: { cx: number; base: number; r: number }) {
  return (
    <g>
      <path d={`M${cx - r} ${base} C${cx - r} ${base - r * 1.25} ${cx - r * 0.25} ${base - r * 1.5} ${cx} ${base - r * 1.85} C${cx + r * 0.25} ${base - r * 1.5} ${cx + r} ${base - r * 1.25} ${cx + r} ${base} Z`} />
      <rect x={cx - 0.8} y={base - r * 1.85 - 9} width={1.6} height={9} />
    </g>
  );
}

export function Skyline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1440 220" preserveAspectRatio="xMidYMax slice" aria-hidden className={cn("block", className)}>
      <g fill="#141c38" opacity="0.85">
        {FAR.map(([x, y, w]) => (
          <rect key={x} x={x} y={y} width={w} height={220 - y} />
        ))}
      </g>
      <g fill="#070b17">
        {NEAR.map(([x, y, w]) => (
          <rect key={x} x={x} y={y} width={w} height={220 - y} />
        ))}
        {/* Mosque: courtyard wall, prayer hall, three domes, four corner minarets */}
        <rect x="292" y="176" width="356" height="44" />
        <rect x="380" y="146" width="180" height="34" />
        <rect x="442" y="134" width="56" height="14" />
        <Dome cx={470} base={136} r={26} />
        <Dome cx={408} base={148} r={15} />
        <Dome cx={532} base={148} r={15} />
        <Minaret x={292} top={70} />
        <Minaret x={639} top={70} />
        <Minaret x={378} top={112} w={7} />
        <Minaret x={555} top={112} w={7} />
        {/* Monument tower: a flared base and a tall tapering shaft */}
        <path d="M948 220 Q962 196 978 192 L990 174 L1003 46 L1011 30 L1019 46 L1032 174 L1044 192 Q1060 196 1074 220 Z" />
        <path d="M1004 30 Q1011 14 1018 30 Z" />
        <rect x="1010.3" y="6" width="1.4" height="10" />
        {/* Trees */}
        {[250, 270, 676, 900, 925, 1090, 1420].map((x, i) => (
          <circle key={x} cx={x} cy={204 - (i % 2) * 4} r={12 + (i % 3) * 3} />
        ))}
        <rect x="0" y="206" width="1440" height="14" />
      </g>
      <g fill="#fbbf24" opacity="0.55">
        {WINDOWS.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="3" height="4" />
        ))}
      </g>
    </svg>
  );
}

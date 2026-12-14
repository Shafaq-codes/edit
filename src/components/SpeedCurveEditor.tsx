import React, { useRef, useState } from 'react';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import type { SpeedCurvePoint } from '../types/editor';

interface SpeedCurveEditorProps {
  points: SpeedCurvePoint[];
  clipDuration: number;
  baseSourceSpan: number; // source duration covered at 1x
  localPlayheadRatio: number; // 0..1
  onChange: (nextPoints: SpeedCurvePoint[], newDuration: number) => void;
  onSeekRatio?: (ratio: number) => void;
}

const MIN_SPEED = 0.1;
const MAX_SPEED = 5.0;

// Logarithmic Y mapping so 1.0x sits near the middle (like CapCut's curve)
function speedToY(speed: number, height: number): number {
  const clamped = Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));
  const minLog = Math.log(MIN_SPEED);
  const maxLog = Math.log(MAX_SPEED);
  const norm = (Math.log(clamped) - minLog) / (maxLog - minLog);
  const pad = 12;
  return height - pad - norm * (height - pad * 2);
}

function yToSpeed(y: number, height: number): number {
  const pad = 12;
  const norm = Math.max(0, Math.min(1, (height - pad - y) / (height - pad * 2)));
  const minLog = Math.log(MIN_SPEED);
  const maxLog = Math.log(MAX_SPEED);
  const val = Math.exp(minLog + norm * (maxLog - minLog));
  return Number(val.toFixed(2));
}

function sampleCurve(pts: SpeedCurvePoint[], u: number): number {
  if (pts.length === 0) return 1;
  if (u <= pts[0].t) return pts[0].speed;
  if (u >= pts[pts.length - 1].t) return pts[pts.length - 1].speed;
  for (let i = 0; i < pts.length - 1; i++) {
    if (u >= pts[i].t && u <= pts[i + 1].t) {
      const span = Math.max(0.0001, pts[i + 1].t - pts[i].t);
      const alpha = (u - pts[i].t) / span;
      const s = alpha * alpha * (3 - 2 * alpha);
      return pts[i].speed + (pts[i + 1].speed - pts[i].speed) * s;
    }
  }
  return 1;
}

export function computeCurveDuration(pts: SpeedCurvePoint[], baseSourceSpan: number): number {
  if (pts.length < 2) return baseSourceSpan;
  const sorted = [...pts].sort((a, b) => a.t - b.t);
  const steps = 40;
  let totalSpeed = 0;
  for (let i = 0; i < steps; i++) {
    totalSpeed += sampleCurve(sorted, (i + 0.5) / steps);
  }
  const avgSpeed = totalSpeed / steps;
  return Math.max(0.2, Number((baseSourceSpan / Math.max(0.1, avgSpeed)).toFixed(2)));
}

export const DEFAULT_CURVE_POINTS: SpeedCurvePoint[] = [
  { t: 0, speed: 1 },
  { t: 0.25, speed: 1 },
  { t: 0.5, speed: 0.3 },
  { t: 0.75, speed: 1 },
  { t: 1, speed: 1 },
];

export const SpeedCurveEditor: React.FC<SpeedCurveEditorProps> = ({
  points,
  clipDuration,
  baseSourceSpan,
  localPlayheadRatio,
  onChange,
  onSeekRatio,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const activePts: SpeedCurvePoint[] =
    points.length >= 2
      ? [...points].sort((a, b) => a.t - b.t)
      : [
          { t: 0, speed: 1 },
          { t: 0.5, speed: 1 },
          { t: 1, speed: 1 },
        ];

  const W = 264;
  const H = 160;
  const padX = 24;
  const plotBottom = H - 16;

  const tToX = (t: number) => padX + t * (W - padX - 8);
  const xToT = (x: number) => Math.max(0, Math.min(1, (x - padX) / (W - padX - 8)));

  // Build smooth SVG curve path
  const pathSamples = 64;
  let pathD = '';
  for (let i = 0; i <= pathSamples; i++) {
    const u = i / pathSamples;
    const x = tToX(u);
    const y = speedToY(sampleCurve(activePts, u), plotBottom);
    pathD += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
  }

  const startDragPoint = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIdx(idx);
    const isEndpoint = idx === 0 || idx === activePts.length - 1;

    const onMove = (ev: MouseEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const rx = ((ev.clientX - rect.left) / rect.width) * W;
      const ry = ((ev.clientY - rect.top) / rect.height) * H;

      const next = activePts.map((p) => ({ ...p }));
      next[idx].speed = yToSpeed(ry, H);
      if (!isEndpoint) {
        const minT = next[idx - 1].t + 0.04;
        const maxT = next[idx + 1].t - 0.04;
        next[idx].t = Math.max(minT, Math.min(maxT, Number(xToT(rx).toFixed(3))));
      }
      onChange(next, computeCurveDuration(next, baseSourceSpan));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAddPointAtPlayhead = () => {
    const t = Math.max(0.05, Math.min(0.95, Number(localPlayheadRatio.toFixed(3))));
    const tooClose = activePts.findIndex((p) => Math.abs(p.t - t) < 0.04);
    if (tooClose !== -1) {
      setSelectedIdx(tooClose);
      return;
    }
    const spd = Number(sampleCurve(activePts, t).toFixed(2));
    const next = [...activePts, { t, speed: spd }].sort((a, b) => a.t - b.t);
    const newIdx = next.findIndex((p) => p.t === t);
    setSelectedIdx(newIdx);
    onChange(next, computeCurveDuration(next, baseSourceSpan));
  };

  const handleDeleteSelected = () => {
    if (selectedIdx === null || selectedIdx === 0 || selectedIdx === activePts.length - 1) return;
    const next = activePts.filter((_, i) => i !== selectedIdx);
    setSelectedIdx(null);
    onChange(next, computeCurveDuration(next, baseSourceSpan));
  };

  const handleReset = () => {
    setSelectedIdx(null);
    onChange([], Number(baseSourceSpan.toFixed(2)));
  };

  const y5x = speedToY(5, plotBottom);
  const y2x = speedToY(2, plotBottom);
  const y1x = speedToY(1, plotBottom);
  const y05x = speedToY(0.5, plotBottom);
  const y01x = speedToY(0.1, plotBottom);
  const playheadX = tToX(Math.max(0, Math.min(1, localPlayheadRatio)));

  const timeTicks: { t: number; label: string }[] = [
    { t: 0, label: '0s' },
    { t: 0.5, label: `${(clipDuration / 2).toFixed(1)}s` },
    { t: 1, label: `${clipDuration.toFixed(1)}s` },
  ];
  if (clipDuration > 1.35) {
    const oneSecT = 1 / clipDuration;
    if (Math.abs(oneSecT - 0.5) > 0.12) {
      timeTicks.push({ t: oneSecT, label: '1s' });
    }
  }

  return (
    <div className="space-y-2.5">
      {/* Top Info + Add/Delete Point */}
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300 font-mono">
          {baseSourceSpan.toFixed(1)}s →{' '}
          <strong className="text-amber-300">{clipDuration.toFixed(1)}s</strong>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleAddPointAtPlayhead}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
            title="Add curve point at playhead"
          >
            <Plus className="w-3 h-3 text-amber-400" /> Add Point
          </button>
          {selectedIdx !== null && selectedIdx !== 0 && selectedIdx !== activePts.length - 1 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="p-1 rounded bg-slate-800 hover:bg-rose-900/50 border border-slate-700 text-rose-400 cursor-pointer"
              title="Delete selected point"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Curve Canvas */}
      <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-1.5 select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          onDoubleClick={(e) => {
            const svg = svgRef.current;
            if (!svg || !onSeekRatio) return;
            const rect = svg.getBoundingClientRect();
            const rx = ((e.clientX - rect.left) / rect.width) * W;
            onSeekRatio(xToT(rx));
          }}
          className="w-full h-40 block overflow-visible cursor-crosshair"
        >
          {/* Vertical Time Grid Lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((gt) => (
            <line
              key={gt}
              x1={tToX(gt)}
              y1={8}
              x2={tToX(gt)}
              y2={plotBottom - 8}
              stroke="#1E293B"
              strokeWidth={1}
            />
          ))}

          {/* Horizontal Speed Guide Lines (5x, 2x, 1x, 0.5x, 0.1x) */}
          <line x1={padX} y1={y5x} x2={W - 8} y2={y5x} stroke="#334155" strokeDasharray="3 3" strokeWidth={1} />
          <line x1={padX} y1={y2x} x2={W - 8} y2={y2x} stroke="#1E293B" strokeDasharray="2 3" strokeWidth={1} />
          <line x1={padX} y1={y1x} x2={W - 8} y2={y1x} stroke="#475569" strokeWidth={1} />
          <line x1={padX} y1={y05x} x2={W - 8} y2={y05x} stroke="#1E293B" strokeDasharray="2 3" strokeWidth={1} />
          <line x1={padX} y1={y01x} x2={W - 8} y2={y01x} stroke="#334155" strokeDasharray="3 3" strokeWidth={1} />

          <text x={2} y={y5x + 3} fill="#94A3B8" fontSize="8" fontFamily="monospace">5x</text>
          <text x={2} y={y2x + 3} fill="#64748B" fontSize="8" fontFamily="monospace">2x</text>
          <text x={2} y={y1x + 3} fill="#E2E8F0" fontSize="8" fontFamily="monospace">1x</text>
          <text x={0} y={y05x + 3} fill="#64748B" fontSize="8" fontFamily="monospace">0.5x</text>
          <text x={0} y={y01x + 3} fill="#94A3B8" fontSize="8" fontFamily="monospace">0.1x</text>

          {/* Bottom Time Labels (0s, 1s, middle, end) */}
          {timeTicks.map((tk) => (
            <g key={tk.label}>
              <line
                x1={tToX(tk.t)}
                y1={8}
                x2={tToX(tk.t)}
                y2={plotBottom - 4}
                stroke={tk.label === '1s' ? '#334155' : 'transparent'}
                strokeDasharray="2 2"
                strokeWidth={1}
              />
              <text
                x={tToX(tk.t)}
                y={H - 3}
                textAnchor={tk.t === 0 ? 'start' : tk.t === 1 ? 'end' : 'middle'}
                fill={tk.label === '1s' ? '#38BDF8' : '#94A3B8'}
                fontSize="8"
                fontFamily="monospace"
              >
                {tk.label}
              </text>
            </g>
          ))}

          {/* Vertical Playhead Line */}
          <line x1={playheadX} y1={4} x2={playheadX} y2={plotBottom - 4} stroke="#FFFFFF" strokeWidth={1.5} opacity={0.9} />

          {/* Smooth Golden Curve */}
          <path d={pathD} fill="none" stroke="#FBBF24" strokeWidth={2} />

          {/* Draggable Control Points */}
          {activePts.map((pt, idx) => {
            const cx = tToX(pt.t);
            const cy = speedToY(pt.speed, plotBottom);
            const isSel = selectedIdx === idx;
            return (
              <g
                key={idx}
                onMouseDown={(e) => startDragPoint(idx, e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 6.5 : 5.5}
                  fill={isSel ? '#FFFFFF' : '#0B0F17'}
                  stroke={isSel ? '#FBBF24' : '#FFFFFF'}
                  strokeWidth={2}
                />
                {isSel && (
                  <text
                    x={cx}
                    y={cy - 10}
                    textAnchor="middle"
                    fill="#FBBF24"
                    fontSize="9"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {pt.speed.toFixed(2)}x
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" /> Reset Curve
        </button>
        <span className="text-slate-500">Drag dots up/down for slow-mo or fast</span>
      </div>
    </div>
  );
};

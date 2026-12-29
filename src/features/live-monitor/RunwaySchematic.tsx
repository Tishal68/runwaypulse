import type { ActiveTrack, MonitoringState, RunwayId } from '../../types/aviation';

interface RunwaySchematicProps {
  runway: RunwayId;
  tracks: ActiveTrack[];
  monitoringState: MonitoringState;
  calibrated?: boolean;
  selectedTrackId?: string | null;
  onSelectTrack?: (trackId: string | null) => void;
}

const TAXIWAYS: Record<RunwayId, Array<{ label: string; x: number }>> = {
  'RWY 27L': [
    { label: 'A1', x: 78 },
    { label: 'A2', x: 155 },
    { label: 'A3', x: 255 },
    { label: 'A4', x: 355 },
    { label: 'A5', x: 432 },
  ],
  'RWY 09R': [
    { label: 'B1', x: 78 },
    { label: 'B2', x: 165 },
    { label: 'B4', x: 280 },
    { label: 'B6', x: 410 },
  ],
};

function trackColor(track: ActiveTrack): string {
  if (track.riskLevel === 'INCURSION') return '#EF4444';
  if (track.riskLevel === 'CAUTION') return '#F59E0B';
  if (track.objectClass === 'wildlife') return '#F59E0B';
  if (track.objectClass === 'vehicle' || track.objectClass === 'person') return '#F97316';
  if (track.objectClass === 'motion') return '#94A3B8';
  return '#3B82F6';
}

export function RunwaySchematic({
  runway,
  tracks,
  monitoringState,
  calibrated = false,
  selectedTrackId = null,
  onSelectTrack,
}: RunwaySchematicProps) {
  const isLive = monitoringState === 'LOCAL_CV_LIVE' || monitoringState === 'BACKEND_LIVE';
  const exits = TAXIWAYS[runway];
  const desig = runway.replace('RWY ', '');

  return (
    <section
      aria-label="Runway surface plan view"
      className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#CBD5E1]">
            Plan-View Strip · {runway}
          </h2>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-medium tabular-nums ${
              calibrated
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#065F46] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#94A3B8]'
            }`}
          >
            {calibrated ? 'CALIBRATED · HOMOGRAPHY' : 'UNCALIBRATED · 2D PROJ'}
          </span>
        </div>

        <span className="font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
          {isLive ? `${tracks.length} active track${tracks.length === 1 ? '' : 's'}` : 'STANDBY'}
        </span>
      </div>

      <svg
        viewBox="0 0 500 96"
        className="w-full h-auto rounded border border-[#E2E8F0] bg-[#0B1120] dark:border-[#1E293B]"
        role="img"
        aria-label={`Top-down schematic for ${runway} showing ${tracks.length} active tracks`}
      >
        {/* Parallel taxiway lane + exit stubs with hold-short bars */}
        <line x1="20" y1="76" x2="480" y2="76" stroke="#1E293B" strokeWidth="6" />
        {exits.map((t) => (
          <g key={t.label}>
            <line x1={t.x} y1="54" x2={t.x} y2="76" stroke="#334155" strokeWidth="5" />
            <line
              x1={t.x - 5}
              y1="61"
              x2={t.x + 5}
              y2="61"
              stroke="#F59E0B"
              strokeWidth="1.2"
              strokeDasharray="2 1.5"
              opacity="0.75"
            />
            <text
              x={t.x}
              y="90"
              textAnchor="middle"
              fill="#64748B"
              fontSize="8"
              fontFamily="IBM Plex Mono, monospace"
            >
              {t.label}
            </text>
          </g>
        ))}

        {/* Runway asphalt strip & subtle TDZ aiming box */}
        <rect x="20" y="22" width="460" height="32" rx="2" fill="#1E293B" stroke="#475569" strokeWidth="1" />
        <rect x="64" y="24" width="128" height="28" fill="#2563EB" opacity="0.08" />

        {/* Threshold piano keys */}
        {[26, 32, 38, 44].map((y) => (
          <g key={y}>
            <rect x="24" y={y} width="10" height="2.4" fill="#CBD5E1" opacity="0.65" />
            <rect x="466" y={y} width="10" height="2.4" fill="#CBD5E1" opacity="0.65" />
          </g>
        ))}

        {/* Edge lines + Centerline dashes */}
        <line x1="20" y1="23" x2="480" y2="23" stroke="#64748B" strokeWidth="0.6" opacity="0.5" />
        <line x1="20" y1="53" x2="480" y2="53" stroke="#64748B" strokeWidth="0.6" opacity="0.5" />
        <line
          x1="56"
          y1="38"
          x2="444"
          y2="38"
          stroke="#CBD5E1"
          strokeWidth="1.2"
          strokeDasharray="10 8"
          opacity="0.7"
        />

        {/* TDZ / Departure tripwire indicator */}
        <line x1="262" y1="19" x2="262" y2="56" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="3 2" />
        <text x="262" y="13" textAnchor="middle" fill="#FBBF24" fontSize="7.5" fontFamily="IBM Plex Mono, monospace">
          TDZ/DEP
        </text>

        {/* Runway designator */}
        <text x="48" y="41" fill="#E2E8F0" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
          {desig}
        </text>

        {/* Live interactive track pips */}
        {tracks.map((tr) => {
          const px = 24 + Math.max(0, Math.min(1, (tr.x + tr.w / 2) / 100)) * 452;
          const py = tr.inRoi ? 38 : tr.isAirborne ? 14 : 63;
          const color = trackColor(tr);
          const vx = Math.max(-18, Math.min(18, (tr.vx ?? 0) * 1.4));
          const isSelected = selectedTrackId === tr.id;
          const tip = `${tr.id} · ${tr.aircraftType} (${Math.round(tr.confidence * 100)}%) · ROT ${tr.rotSec.toFixed(1)}s`;
          return (
            <g
              key={tr.id}
              className={onSelectTrack ? 'cursor-pointer' : undefined}
              onClick={() => onSelectTrack?.(isSelected ? null : tr.id)}
            >
              <title>{tip}</title>
              {isSelected && (
                <circle
                  cx={px}
                  cy={py}
                  r="8"
                  fill="none"
                  stroke="#93C5FD"
                  strokeWidth="1.4"
                  strokeDasharray="2.5 1.5"
                />
              )}
              {Math.abs(vx) > 1 && (
                <line x1={px} y1={py} x2={px + vx} y2={py} stroke={color} strokeWidth="1.5" opacity="0.85" />
              )}
              <circle
                cx={px}
                cy={py}
                r="4.5"
                fill={color}
                stroke={isSelected ? '#FFFFFF' : '#0F172A'}
                strokeWidth={isSelected ? '1.6' : '1.2'}
              />
              <text
                x={px}
                y={py - 9}
                textAnchor="middle"
                fill={isSelected ? '#93C5FD' : '#F8FAFC'}
                fontSize="8"
                fontWeight={isSelected ? '700' : '500'}
                fontFamily="IBM Plex Mono, monospace"
              >
                {tr.id}
              </text>
            </g>
          );
        })}

        {tracks.length === 0 && (
          <g>
            <rect
              x="166"
              y="29"
              width="168"
              height="18"
              rx="3"
              fill="#0B1120"
              stroke="#334155"
              strokeWidth="1"
            />
            <text
              x="250"
              y="41"
              textAnchor="middle"
              fill="#94A3B8"
              fontSize="8.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              {isLive ? 'NO ACTIVE TARGETS IN ROI' : 'STANDBY — NO ACTIVE FEED'}
            </text>
          </g>
        )}
      </svg>
    </section>
  );
}

import type { ActiveTrack, RiskLevel, RunwayId } from '../../types/aviation';

interface RunwaySchematicProps {
  runway: RunwayId;
  tracks: ActiveTrack[];
  riskLevel?: RiskLevel;
  selectedTrackId?: string | null;
  onSelectTrack?: (id: string | null) => void;
}

function getTrackAccent(track: ActiveTrack, isIncursion: boolean): string {
  if (isIncursion || track.incursionAlert) return '#DC4444';
  if (track.objectClass === 'aircraft') return '#2563EB';
  if (track.objectClass === 'vehicle') return '#F59E0B';
  if (track.objectClass === 'wildlife') return '#0F9D91';
  return '#64748B';
}

export function RunwaySchematic({
  runway,
  tracks,
  riskLevel = 'CLEAR',
  selectedTrackId = null,
  onSelectTrack,
}: RunwaySchematicProps) {
  const leftEnd = runway === 'RWY 27L' ? '27L' : '09R';
  const rightEnd = runway === 'RWY 27L' ? '09R' : '27L';

  const statusMeta =
    riskLevel === 'INCURSION'
      ? {
          label: 'INCURSION',
          cls: 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]',
        }
      : riskLevel === 'CAUTION'
        ? {
            label: 'CAUTION',
            cls: 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]',
          }
        : {
            label: 'CLEAR',
            cls: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]',
          };

  return (
    <section
      aria-label="2D runway corridor plan view"
      className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            2D Plan View · {runway}
          </h3>
          <span className="rounded border border-[#E2E8F0] bg-[#F4F6F9] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]">
            UNCALIBRATED (2D PROJ)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
          <span className="hidden items-center gap-1 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
            Aircraft
          </span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
            Vehicle
          </span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-[#0F9D91]" />
            Wildlife
          </span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-[#DC4444]" />
            Incursion
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${statusMeta.cls}`}
          >
            {statusMeta.label}
          </span>
        </div>
      </div>

      <svg
        viewBox="0 0 560 88"
        role="img"
        aria-label={`${runway} schematic showing ${tracks.length} active tracks`}
        className="mt-2 h-[74px] w-full select-none rounded border border-[#CBD5E1] bg-[#17243A] dark:border-[#334155]"
      >
        {/* Runway surface strip */}
        <rect
          x="16"
          y="18"
          width="528"
          height="52"
          rx="2"
          fill="#0F172A"
          stroke={riskLevel === 'INCURSION' ? '#DC4444' : '#334155'}
          strokeWidth={riskLevel === 'INCURSION' ? '1.5' : '1'}
        />

        {/* Touchdown Zone (TDZ) shaded area */}
        <rect x="74" y="20" width="96" height="48" fill="#0F9D91" fillOpacity="0.1" />
        <line
          x1="122"
          y1="20"
          x2="122"
          y2="68"
          stroke="#0F9D91"
          strokeWidth="1"
          strokeDasharray="3 3"
          strokeOpacity="0.7"
        />
        <text
          x="122"
          y="13"
          textAnchor="middle"
          fill="#0F9D91"
          fontSize="7.5"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          TDZ
        </text>

        {/* Taxiway Exit & Hold-short indicators */}
        {[
          { label: 'TWY A1', x: 230 },
          { label: 'TWY B2', x: 350 },
          { label: 'TWY C4', x: 462 },
        ].map((twy) => (
          <g key={twy.label}>
            <line x1={twy.x} y1="68" x2={twy.x} y2="84" stroke="#475569" strokeWidth="10" />
            <line
              x1={twy.x - 8}
              y1="72"
              x2={twy.x + 8}
              y2="72"
              stroke="#F59E0B"
              strokeWidth="1.2"
              strokeDasharray="2 1"
            />
            <text
              x={twy.x}
              y="84"
              textAnchor="middle"
              fill="#94A3B8"
              fontSize="7"
              fontFamily="JetBrains Mono, monospace"
            >
              {twy.label}
            </text>
          </g>
        ))}

        {/* Threshold piano keys left */}
        {[23, 29, 35, 51, 57, 63].map((yPos) => (
          <rect
            key={`l-${yPos}`}
            x="22"
            y={yPos}
            width="10"
            height="2.5"
            fill="#E2E8F0"
            fillOpacity="0.55"
          />
        ))}
        {/* Threshold piano keys right */}
        {[23, 29, 35, 51, 57, 63].map((yPos) => (
          <rect
            key={`r-${yPos}`}
            x="528"
            y={yPos}
            width="10"
            height="2.5"
            fill="#E2E8F0"
            fillOpacity="0.55"
          />
        ))}

        {/* Centerline dashed line */}
        <line
          x1="62"
          y1="44"
          x2="498"
          y2="44"
          stroke="#CBD5E1"
          strokeWidth="1.2"
          strokeDasharray="8 6"
          strokeOpacity="0.45"
        />

        {/* Runway end labels */}
        <text
          x="46"
          y="47"
          textAnchor="middle"
          fill="#E2E8F0"
          fillOpacity="0.85"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="700"
        >
          {leftEnd}
        </text>
        <text
          x="514"
          y="47"
          textAnchor="middle"
          fill="#64748B"
          fontSize="9"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          {rightEnd}
        </text>

        {/* Empty corridor message */}
        {tracks.length === 0 && (
          <text
            x="280"
            y="47"
            textAnchor="middle"
            fill="#64748B"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            NO ACTIVE TRACKS IN RUNWAY CORRIDOR
          </text>
        )}

        {/* Active tracks */}
        {tracks.map((track) => {
          const cx = Math.max(46, Math.min(514, 46 + (track.x / 100) * 468));
          const cy = Math.max(24, Math.min(64, 24 + (track.y / 100) * 40));
          const isIncursion =
            riskLevel === 'INCURSION' &&
            (track.objectClass === 'vehicle' || track.objectClass === 'person');
          const accent = getTrackAccent(track, isIncursion);
          const isSelected = selectedTrackId === track.id;

          return (
            <g
              key={track.id}
              onClick={() => onSelectTrack?.(isSelected ? null : track.id)}
              className={onSelectTrack ? 'cursor-pointer' : undefined}
            >
              <title>
                {`${track.id} · ${track.callsign || track.aircraftType} · ${track.phase} · ${Math.round(track.confidence * 100)}%`}
              </title>
              {isSelected && (
                <circle
                  cx={cx}
                  cy={cy}
                  r="9"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeDasharray="2 1"
                />
              )}
              <circle cx={cx} cy={cy} r="5" fill={accent} stroke="#0F172A" strokeWidth="1.2" />
              <text
                x={cx}
                y={cy - 8}
                textAnchor="middle"
                fill="#F8FAFC"
                fontSize="7.5"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {track.id}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

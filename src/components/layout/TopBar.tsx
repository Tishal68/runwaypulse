import { Menu, Moon, Sun } from 'lucide-react';
import type { MonitoringState, OperatingMode, RunwayId } from '../../types/aviation';

interface TopBarProps {
  activeRunway: RunwayId;
  onSelectRunway: (rwy: RunwayId) => void;
  utcClock: string;
  monitoringState: MonitoringState;
  operatingMode: OperatingMode;
  reconnectAttempt: number;
  lastTelemetryAgeSec: number | null;
  latencyMs: number;
  fps: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileMenu: () => void;
  onOpenSettings: () => void;
}

const MONITORING_META: Record<
  MonitoringState,
  { label: string; dotClass: string; pillClass: string }
> = {
  MODEL_LOADING: {
    label: 'MODEL LOADING',
    dotClass: 'bg-[#2563EB] dark:bg-[#60A5FA] animate-pulse',
    pillClass:
      'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] dark:bg-[#1E293B] dark:text-[#93C5FD] dark:border-[#334155]',
  },
  BUFFERING: {
    label: 'BUFFERING',
    dotClass: 'bg-[#D97706] dark:bg-[#FBBF24] animate-pulse',
    pillClass:
      'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/30 dark:text-[#FCD34D] dark:border-[#92400E]',
  },
  LOCAL_CV_LIVE: {
    label: 'LOCAL CV LIVE',
    dotClass: 'bg-[#2563EB] dark:bg-[#60A5FA]',
    pillClass:
      'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] dark:bg-[#1E293B] dark:text-[#93C5FD] dark:border-[#334155]',
  },
  BACKEND_LIVE: {
    label: 'BACKEND LIVE',
    dotClass: 'bg-[#059669] dark:bg-[#34D399]',
    pillClass:
      'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7] dark:border-[#065F46]',
  },
  STALE: {
    label: 'STALE',
    dotClass: 'bg-[#D97706] dark:bg-[#FBBF24]',
    pillClass:
      'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/35 dark:text-[#FCD34D] dark:border-[#92400E]',
  },
  PAUSED: {
    label: 'PAUSED',
    dotClass: 'bg-[#64748B] dark:bg-[#94A3B8]',
    pillClass:
      'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:border-[#334155]',
  },
  OFFLINE: {
    label: 'OFFLINE',
    dotClass: 'bg-[#DC2626] dark:bg-[#F87171]',
    pillClass:
      'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] dark:bg-[#7F1D1D]/30 dark:text-[#FCA5A5] dark:border-[#991B1B]',
  },
  NO_FEED: {
    label: 'NO FEED',
    dotClass: 'bg-[#94A3B8] dark:bg-[#64748B]',
    pillClass:
      'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] dark:bg-[#0F172A] dark:text-[#94A3B8] dark:border-[#334155]',
  },
};

export function TopBar({
  activeRunway,
  onSelectRunway,
  utcClock,
  monitoringState,
  operatingMode,
  reconnectAttempt,
  lastTelemetryAgeSec,
  latencyMs,
  fps,
  darkMode,
  onToggleDarkMode,
  onOpenMobileMenu,
  onOpenSettings,
}: TopBarProps) {
  const status = MONITORING_META[monitoringState];

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#FFFFFF] px-4 lg:px-6 dark:border-[#1E293B] dark:bg-[#0F172A]">
      {/* Left zone: Mobile toggle + Active Runway selector + real monitoring state */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex lg:hidden h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:text-[#F1F5F9] dark:hover:bg-slate-800"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div
          className="flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#334155] dark:bg-[#090E1A]"
          role="group"
          aria-label="Active runway selector"
        >
          {(['RWY 27L', 'RWY 09R'] as RunwayId[]).map((rwy) => {
            const active = activeRunway === rwy;
            return (
              <button
                key={rwy}
                type="button"
                onClick={() => onSelectRunway(rwy)}
                aria-pressed={active}
                className={`rounded px-2.5 py-1 font-mono text-[12px] font-medium tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {rwy}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Configure video source or backend connection"
          className={`hidden sm:inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 cursor-pointer ${status.pillClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} aria-hidden="true" />
          {status.label}
        </button>

        {operatingMode === 'backend' && (
          <span className="hidden xl:inline font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
            {monitoringState === 'OFFLINE' && reconnectAttempt > 0
              ? `Retry #${reconnectAttempt}`
              : lastTelemetryAgeSec !== null
              ? `Last telemetry ${lastTelemetryAgeSec}s ago`
              : 'Awaiting telemetry'}
          </span>
        )}
      </div>

      {/* Right zone: Live UTC clock, latency, FPS, Light/Dark toggle */}
      <div className="flex items-center gap-3 md:gap-5 shrink-0">
        <div className="hidden md:flex items-center gap-4 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
          <span className="font-mono tabular-nums whitespace-nowrap">
            <span className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">
              {latencyMs.toFixed(1)}
            </span>{' '}
            ms
          </span>
          <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">
            |
          </span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            <span className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">
              {fps.toFixed(1)}
            </span>{' '}
            FPS
          </span>
        </div>

        <div className="font-mono text-[12px] font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
          {utcClock} UTC
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          title={darkMode ? 'Switch to Day Tower (Light)' : 'Switch to Night Tower (Dark)'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-slate-50 hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-slate-700 transition-colors cursor-pointer"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
}

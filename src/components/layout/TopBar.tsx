import { useState } from 'react';
import { ChevronDown, Menu, Moon, Settings, Sun, User } from 'lucide-react';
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
    dotClass: 'bg-[#2563EB] animate-pulse',
    pillClass:
      'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE] dark:bg-[#1E3A8A]/35 dark:text-[#93C5FD] dark:border-[#1D4ED8]',
  },
  BUFFERING: {
    label: 'BUFFERING',
    dotClass: 'bg-[#F59E0B] animate-pulse',
    pillClass:
      'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/30 dark:text-[#FCD34D] dark:border-[#92400E]',
  },
  LOCAL_CV_LIVE: {
    label: 'LOCAL CV LIVE',
    dotClass: 'bg-[#0F9D91]',
    pillClass:
      'bg-[#F0FDFA] text-[#0F9D91] border-[#99F6E4] dark:bg-[#134E4A]/40 dark:text-[#5EEAD4] dark:border-[#0F766E]',
  },
  BACKEND_LIVE: {
    label: 'BACKEND LIVE',
    dotClass: 'bg-[#16A36A]',
    pillClass:
      'bg-[#ECFDF5] text-[#16A36A] border-[#A7F3D0] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7] dark:border-[#065F46]',
  },
  STALE: {
    label: 'STALE FEED',
    dotClass: 'bg-[#F59E0B]',
    pillClass:
      'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/35 dark:text-[#FCD34D] dark:border-[#92400E]',
  },
  PAUSED: {
    label: 'PAUSED',
    dotClass: 'bg-[#64748B]',
    pillClass:
      'bg-[#F4F6F9] text-[#64748B] border-[#E2E8F0] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:border-[#334155]',
  },
  OFFLINE: {
    label: 'OFFLINE',
    dotClass: 'bg-[#DC4444]',
    pillClass:
      'bg-[#FEF2F2] text-[#DC4444] border-[#FECACA] dark:bg-[#7F1D1D]/30 dark:text-[#FCA5A5] dark:border-[#991B1B]',
  },
  NO_FEED: {
    label: 'NO VIDEO',
    dotClass: 'bg-[#64748B]',
    pillClass:
      'bg-[#F4F6F9] text-[#64748B] border-[#E2E8F0] dark:bg-[#1E293B] dark:text-[#94A3B8] dark:border-[#334155]',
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
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#FFFFFF] px-4 lg:px-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
      {/* Left zone: Mobile drawer toggle + 27L/09R selector + Feed status */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex lg:hidden h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:text-[#E2E8F0] dark:hover:bg-slate-800"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div
          className="flex items-center rounded-md border border-[#E2E8F0] bg-[#F4F6F9] p-0.5 dark:border-[#334155] dark:bg-[#0B111E]"
          role="group"
          aria-label="Active runway selector"
        >
          {(['RWY 27L', 'RWY 09R'] as RunwayId[]).map((rwy) => {
            const active = activeRunway === rwy;
            const shortCode = rwy.replace('RWY ', '');
            return (
              <button
                key={rwy}
                type="button"
                onClick={() => onSelectRunway(rwy)}
                aria-pressed={active}
                title={`Select ${rwy}`}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FFFFFF] text-[#2563EB] shadow-2xs dark:bg-[#1E293B] dark:text-[#60A5FA]'
                    : 'text-[#64748B] hover:text-[#172033] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {shortCode}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Configure video source or backend connection"
          className={`hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 cursor-pointer ${status.pillClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} aria-hidden="true" />
          {status.label}
        </button>

        {operatingMode === 'backend' && (
          <span className="hidden xl:inline font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
            {monitoringState === 'OFFLINE' && reconnectAttempt > 0
              ? `Retry #${reconnectAttempt}`
              : lastTelemetryAgeSec !== null
              ? `Telemetry ${lastTelemetryAgeSec}s ago`
              : 'FastAPI ready'}
          </span>
        )}
      </div>

      {/* Right zone: Processing FPS, Latency, UTC clock, User/Profile menu */}
      <div className="relative flex items-center gap-2.5 md:gap-4 shrink-0">
        <div className="hidden md:flex items-center gap-3 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
          <span className="font-mono tabular-nums whitespace-nowrap">
            FPS{' '}
            <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {fps.toFixed(1)}
            </span>
          </span>
          <span className="text-[#E2E8F0] dark:text-[#334155]" aria-hidden="true">
            |
          </span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            Latency{' '}
            <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {latencyMs.toFixed(1)}
            </span>{' '}
            ms
          </span>
        </div>

        <div className="rounded bg-[#F4F6F9] px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-[#172033] dark:bg-[#1E293B] dark:text-[#F8FAFC] whitespace-nowrap">
          {utcClock} UTC
        </div>

        <button
          type="button"
          onClick={() => setProfileOpen((o) => !o)}
          aria-expanded={profileOpen}
          aria-label="Operator profile and preferences"
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[12px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB]/25 dark:text-[#93C5FD]">
            <User className="h-3 w-3" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline">Operator</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
        </button>

        {profileOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-40 mt-1.5 w-56 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-2 shadow-lg dark:border-[#334155] dark:bg-[#0F172A]"
          >
            <div className="border-b border-[#E2E8F0] px-2.5 py-2 dark:border-[#1E293B]">
              <div className="text-[12px] font-semibold text-[#172033] dark:text-[#F8FAFC]">
                CV Operator Workstation
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                Mode: {operatingMode === 'backend' ? 'FastAPI ONNX' : 'Local Browser CV'}
              </div>
            </div>

            <div className="mt-1 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleDarkMode();
                  setProfileOpen(false);
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-[12px] text-[#172033] hover:bg-[#F4F6F9] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  {darkMode ? 'Light Engineering Theme' : 'Dark Theme'}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onOpenSettings();
                  setProfileOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-[12px] text-[#172033] hover:bg-[#F4F6F9] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B] cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                System Settings
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

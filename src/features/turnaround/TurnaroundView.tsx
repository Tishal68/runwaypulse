import { CheckCircle2, Clock, Info, Plane, Users } from 'lucide-react';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';
import type { TurnaroundAircraft } from '../../types/aviation';

interface TurnaroundViewProps {
  aircraft: TurnaroundAircraft[];
  onAdvanceMilestone: (id: string) => void;
}

function formatCountdown(sec: number): string {
  const abs = Math.abs(sec);
  const mins = Math.floor(abs / 60);
  const rem = abs % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return sec < 0 ? `-${formatted}` : formatted;
}

export function TurnaroundView({ aircraft, onAdvanceMilestone }: TurnaroundViewProps) {
  return (
    <div className="space-y-4">
      {/* Header & Honest Prototype Banner */}
      <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Turnaround &amp; Target Off-Block Time (TOBT)
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Stand turnaround milestone tracking and delay threshold indicators.
            </p>
          </div>
          <ProvenanceBadge source="demo" />
        </div>

        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#1E3A8A] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/25 dark:text-[#BFDBFE]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
          <span>
            <strong>Demonstration Module:</strong> Stand schedules, gate assignments, and TOBT countdowns below operate on local session seed data rather than a live airport A-CDM/SITA backend feed.
          </span>
        </div>
      </div>

      {/* Turnaround Stand Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {aircraft.map((ac) => {
          const isComplete =
            ac.currentStepIndex === ac.milestones.length - 1 &&
            Boolean(ac.milestones[ac.milestones.length - 1].completedAtUtc);
          const isDelayed = !isComplete && ac.tobtRemainingSec < 0;
          const isUrgent = !isComplete && ac.tobtRemainingSec >= 0 && ac.tobtRemainingSec < 300;
          const activeMilestone = ac.milestones[ac.currentStepIndex];

          const badgeCls = isComplete
            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
            : isDelayed
              ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]'
              : isUrgent
                ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]'
                : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]';

          return (
            <section
              key={ac.id}
              className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#1E293B]">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F4F6F9] text-[#2563EB] dark:border-[#1E293B] dark:bg-[#17243A]">
                    <Plane className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                        {ac.flightNumber}
                      </span>
                      <span className="rounded bg-[#F4F6F9] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#64748B] dark:bg-[#17243A] dark:text-[#94A3B8]">
                        {ac.aircraftType}
                      </span>
                      <ProvenanceBadge source={ac.source ?? 'demo'} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      <span>{ac.gate}</span>
                      <span>
                        {ac.origin} &rarr; {ac.destination}
                      </span>
                      <span>In-block: {ac.arrivedUtc} UTC</span>
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${badgeCls}`}
                  >
                    <Clock className="h-3 w-3" />
                    {isComplete
                      ? 'OFF-BLOCK'
                      : isDelayed
                        ? `DELAY ${formatCountdown(ac.tobtRemainingSec)}`
                        : `TOBT ${formatCountdown(ac.tobtRemainingSec)}`}
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                    <Users className="h-3 w-3" />
                    {ac.groundHandler}
                  </div>
                </div>
              </div>

              {/* 6-Step Milestone Timeline */}
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ac.milestones.map((m, idx) => {
                  const done = Boolean(m.completedAtUtc);
                  const active = !done && idx === ac.currentStepIndex;
                  return (
                    <div
                      key={m.key}
                      className={`rounded-md border px-2.5 py-2 text-[11px] ${
                        done
                          ? 'border-[#BBF7D0] bg-[#F0FDF4]/70 dark:border-[#14532D] dark:bg-[#052E16]/30'
                          : active
                            ? 'border-[#2563EB] bg-[#EFF6FF]/70 dark:border-[#3B82F6] dark:bg-[#1E3A8A]/25'
                            : 'border-[#E2E8F0] bg-[#F4F6F9]/50 dark:border-[#1E293B] dark:bg-[#17243A]/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-medium text-[#172033] dark:text-[#E2E8F0]">
                        <span className="truncate">{m.label}</span>
                        {done && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16A36A]" />}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                        {done
                          ? `${m.completedAtUtc} UTC`
                          : active
                            ? 'In Progress'
                            : 'Pending'}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Current phase:{' '}
                  <strong className="font-medium text-[#172033] dark:text-[#E2E8F0]">
                    {isComplete ? 'Pushback Complete' : activeMilestone?.label ?? '—'}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={isComplete}
                  onClick={() => onAdvanceMilestone(ac.id)}
                  className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#E2E8F0] disabled:text-[#64748B] dark:disabled:bg-[#1E293B]"
                >
                  {isComplete ? 'Completed' : 'Advance Milestone'}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

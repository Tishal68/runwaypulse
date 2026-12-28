import { ArrowRight, Check } from 'lucide-react';
import type { TurnaroundAircraft } from '../../types/aviation';
import { formatCountdown } from '../../utils/simulation';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';

interface TurnaroundViewProps {
  aircraft: TurnaroundAircraft[];
  onAdvanceMilestone: (id: string) => void;
}

export function TurnaroundView({ aircraft, onAdvanceMilestone }: TurnaroundViewProps) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
          Turnaround &amp; TOBT
        </h1>
        <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
          Stand milestone tracking and live Target Off-Block Time (TOBT) countdowns for arrived flights.
        </p>
      </div>

      <div className="space-y-4">
        {aircraft.map((ac) => {
          const isDelayed = ac.tobtRemainingSec < 0;
          const isComplete =
            ac.currentStepIndex === ac.milestones.length - 1 &&
            Boolean(ac.milestones[ac.milestones.length - 1].completedAtUtc);
          const isUrgent = !isDelayed && ac.tobtRemainingSec <= 300;

          return (
            <section
              key={ac.id}
              className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]"
            >
              {/* Header row */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="font-mono text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {ac.flightNumber}
                  </h2>
                  <ProvenanceBadge source={ac.source ?? 'demo'} />
                  <span className="text-[13px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                    {ac.aircraftType}
                  </span>
                  <span className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {ac.gate} · {ac.origin} → {ac.destination} · {ac.groundHandler}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      TOBT Countdown
                    </div>
                    <div
                      className={`font-mono text-xl font-semibold tabular-nums ${
                        isComplete
                          ? 'text-[#059669] dark:text-[#34D399]'
                          : isDelayed
                          ? 'text-[#DC2626] dark:text-[#F87171]'
                          : isUrgent
                          ? 'text-[#D97706] dark:text-[#FBBF24]'
                          : 'text-[#0F172A] dark:text-[#F8FAFC]'
                      }`}
                    >
                      {isComplete ? 'OFF-BLOCK' : formatCountdown(ac.tobtRemainingSec)}
                    </div>
                  </div>

                  {!isComplete && (
                    <button
                      type="button"
                      onClick={() => onAdvanceMilestone(ac.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[12px] font-medium text-[#0F172A] hover:bg-[#EFF6FF] hover:border-[#2563EB] hover:text-[#1D4ED8] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:border-[#60A5FA] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      {ac.currentStepIndex === ac.milestones.length - 1
                        ? 'Complete Pushback'
                        : 'Advance Step'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Step-by-step milestone tracker */}
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {ac.milestones.map((m, idx) => {
                  const completed = idx < ac.currentStepIndex || Boolean(m.completedAtUtc);
                  const active = idx === ac.currentStepIndex && !completed;

                  return (
                    <div
                      key={m.key}
                      className={`relative rounded-md border px-3 py-2.5 transition-colors ${
                        completed
                          ? 'border-[#A7F3D0] bg-[#ECFDF5]/60 dark:border-[#065F46] dark:bg-[#064E3B]/25'
                          : active
                          ? 'border-[#93C5FD] bg-[#EFF6FF] dark:border-[#1D4ED8] dark:bg-[#1E3A8A]/25'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          0{idx + 1}
                        </span>
                        {completed ? (
                          <Check className="h-3.5 w-3.5 text-[#059669] dark:text-[#34D399]" aria-label="Completed" />
                        ) : active ? (
                          <span className="font-mono text-[10px] font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                            ACTIVE
                          </span>
                        ) : null}
                      </div>
                      <div
                        className={`mt-1.5 text-[12px] font-medium leading-tight ${
                          completed || active
                            ? 'text-[#0F172A] dark:text-[#F8FAFC]'
                            : 'text-[#64748B] dark:text-[#94A3B8]'
                        }`}
                      >
                        {m.label}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                        {m.completedAtUtc ? `${m.completedAtUtc} UTC` : active ? 'In progress' : 'Pending'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

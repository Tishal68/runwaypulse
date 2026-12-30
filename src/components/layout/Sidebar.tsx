import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  X,
} from 'lucide-react';
import type { ViewId } from '../../types/aviation';

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  openAlertsCount: number;
}

const NAV_ITEMS: Array<{
  id: ViewId;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'live', label: 'Live Monitor', icon: Activity },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'archive', label: 'Flight Archive', icon: Archive },
  { id: 'fod', label: 'FOD & Wildlife', icon: AlertTriangle },
  { id: 'turnaround', label: 'Turnaround & TOBT', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  openAlertsCount,
}: SidebarProps) {
  const handleSelect = (id: ViewId) => {
    onSelectView(id);
    onCloseMobile();
  };

  const renderBrand = (isCollapsed: boolean) => (
    <div
      className={`flex h-12 items-center border-b border-white/10 ${
        isCollapsed ? 'justify-center px-2' : 'justify-between px-3.5'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#2563EB] text-white"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1">
            <path d="M5 19L10.5 5H13.5L19 19" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M12 7V11M12 14V18" strokeLinecap="round" strokeDasharray="1.5 2" />
          </svg>
        </div>
        {!isCollapsed && (
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold tracking-tight text-white whitespace-nowrap">
              RunwayPulse
            </div>
            <div className="truncate text-[10px] font-medium text-slate-400 whitespace-nowrap">
              AI &amp; CV Surveillance
            </div>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Collapse sidebar"
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const renderNav = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-0.5 p-2" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeView === item.id;
        const showCount = item.id === 'fod' && openAlertsCount > 0;

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelect(item.id)}
            aria-current={isActive ? 'page' : undefined}
            title={
              isCollapsed
                ? showCount
                  ? `${item.label} (${openAlertsCount} unresolved)`
                  : item.label
                : undefined
            }
            aria-label={
              isCollapsed
                ? showCount
                  ? `${item.label}, ${openAlertsCount} unresolved alerts`
                  : item.label
                : undefined
            }
            className={`group relative flex w-full items-center rounded-md text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              isCollapsed ? 'justify-center px-2 py-2' : 'justify-between px-3 py-2'
            } ${
              isActive
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </span>
            {isCollapsed && showCount && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC4444] px-1 font-mono text-[9px] font-semibold leading-none text-white tabular-nums"
              >
                {openAlertsCount > 99 ? '99+' : openAlertsCount}
              </span>
            )}
            {!isCollapsed && showCount && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono tabular-nums text-[10px] font-semibold ${
                  isActive ? 'bg-white/20 text-white' : 'bg-[#DC4444] text-white'
                }`}
              >
                {openAlertsCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop Engineering Sidebar (#17243A) */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#17243A] text-white border-r border-[#1E2E4A] transition-[width] duration-150 ${
          collapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderBrand(collapsed)}
        {renderNav(collapsed)}
        {collapsed ? (
          <div className="border-t border-white/10 p-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="flex w-full items-center justify-center rounded py-2 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="border-t border-white/10 px-3.5 py-3 text-[11px] text-slate-400">
            <div className="font-medium text-slate-200">B.Tech AI &amp; DS Project</div>
            <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
              Situational-awareness prototype · Not certified for primary ATC use
            </div>
          </div>
        )}
      </aside>

      {/* Mobile slide-over navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#172033]/55"
          />
          <aside className="relative z-10 flex w-60 max-w-[80vw] flex-col bg-[#17243A] text-white border-r border-[#1E2E4A]">
            <div className="flex h-12 items-center justify-between border-b border-white/10 px-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-white">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <path d="M5 19L10.5 5H13.5L19 19" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M12 7V11M12 14V18" strokeLinecap="round" strokeDasharray="1.5 2" />
                  </svg>
                </div>
                <span className="text-[14px] font-semibold tracking-tight text-white">
                  RunwayPulse
                </span>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close menu"
                className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNav(false)}
          </aside>
        </div>
      )}
    </>
  );
}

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
      className={`flex h-14 items-center border-b border-[#E2E8F0] dark:border-[#1E293B] ${
        isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0F172A] text-white dark:bg-[#2563EB]"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 19L10.5 5H13.5L20 19" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M12 7V11M12 14V18" strokeLinecap="round" strokeDasharray="1.5 2" />
          </svg>
        </div>
        {!isCollapsed && (
          <span className="truncate text-[15px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
            RunwayPulse
          </span>
        )}
      </div>

      {!isCollapsed && (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Collapse sidebar"
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800 dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const renderNav = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-1 p-2.5" aria-label="Main navigation">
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
                  ? `${item.label} (${openAlertsCount} active alerts)`
                  : item.label
                : undefined
            }
            aria-label={
              isCollapsed
                ? showCount
                  ? `${item.label}, ${openAlertsCount} active alerts`
                  : item.label
                : undefined
            }
            className={`group relative flex w-full items-center rounded-md text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2.5'
            } ${
              isActive
                ? 'bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E293B] dark:text-[#60A5FA]'
                : 'text-[#475569] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800/70 dark:hover:text-[#F1F5F9]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </span>
            {isCollapsed && showCount && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 font-mono text-[9px] font-semibold leading-none text-white tabular-nums"
              >
                {openAlertsCount > 99 ? '99+' : openAlertsCount}
              </span>
            )}
            {!isCollapsed && showCount && (
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[#DC2626] dark:text-[#F87171]">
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
      {/* Desktop slim collapsible sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A] transition-[width] duration-200 ease-out ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        {renderBrand(collapsed)}
        {renderNav(collapsed)}
        {collapsed && (
          <div className="border-t border-[#E2E8F0] p-2.5 dark:border-[#1E293B]">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="flex w-full items-center justify-center rounded-md py-2 text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800 dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}
        {!collapsed && (
          <div className="border-t border-[#E2E8F0] px-4 py-3 text-[11px] text-[#64748B] dark:border-[#1E293B] dark:text-[#94A3B8]">
            <div className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">Tower Console</div>
            <div className="mt-0.5 leading-snug text-[10px]">
              Situational-awareness prototype · Not certified for primary ATC separation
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
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col border-r border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-4 dark:border-[#1E293B]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0F172A] text-white dark:bg-[#2563EB]">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M4 19L10.5 5H13.5L20 19" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M12 7V11M12 14V18" strokeLinecap="round" strokeDasharray="1.5 2" />
                  </svg>
                </div>
                <span className="text-[15px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                  RunwayPulse
                </span>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close menu"
                className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 dark:text-[#94A3B8] dark:hover:bg-slate-800"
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

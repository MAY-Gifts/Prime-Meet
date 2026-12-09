import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { DEFAULT_PROFILE_AVATAR } from '../../data/sampleData';
import {
  formatReminderLabel,
  formatTimeDisplay,
  sanitizeAvatarUrl,
} from '../../utils/meetingUtils';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/calendar', label: 'Calendar', icon: Calendar },
  { to: '/meetings', label: 'Meetings', icon: ListTodo },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/calendar': 'Calendar',
  '/meetings': 'Meetings',
  '/settings': 'Settings',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const {
    profile,
    openCreateModal,
    activeReminderAlert,
    dismissReminderAlert,
    setSelectedMeeting,
    setCommandPaletteOpen,
  } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const pageTitle = ROUTE_TITLES[location.pathname] || 'Workspace';
  const displayName = profile?.fullName || user?.fullName || 'Elena Vance';
  const displayRole = profile?.roleTitle || 'Solutions Architect';
  const rawAvatar = profile ? profile.avatarUrl : DEFAULT_PROFILE_AVATAR;
  const avatarSrc = sanitizeAvatarUrl(rawAvatar);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarSrc]);

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const SidebarContent = ({ isMobile = false }: { isMobile?: boolean }) => (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div
          className={`flex h-16 items-center border-b border-slate-200 px-4 ${
            collapsed && !isMobile ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
              <CalendarCheck2 className="h-4 w-4" />
            </div>
            {(!collapsed || isMobile) && (
              <span className="truncate font-display text-base font-bold tracking-tight text-slate-900">
                PrimeMeet
              </span>
            )}
          </div>

          {!isMobile && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-3">
          {(!collapsed || isMobile) && (
            <p className="mb-1.5 px-3 text-[11px] font-medium text-slate-400">
              Workspace
            </p>
          )}
          <nav aria-label="Primary navigation" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileNavOpen(false)}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={({ isActive }) =>
                    `flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      collapsed && !isMobile ? 'justify-center px-2' : ''
                    } ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {(!collapsed || isMobile) && <span>{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="border-t border-slate-200 p-3">
        <NavLink
          to="/settings"
          onClick={() => setMobileNavOpen(false)}
          title={collapsed && !isMobile ? `${displayName} · Profile & Settings` : 'Profile & Settings'}
          className={`flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-slate-100 ${
            collapsed && !isMobile ? 'justify-center' : ''
          }`}
        >
          {!avatarFailed && avatarSrc ? (
            <img
              src={avatarSrc}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
              {initials || 'EV'}
            </div>
          )}

          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{displayName}</p>
              <p className="truncate text-xs text-slate-500">{displayRole}</p>
            </div>
          )}
        </NavLink>

        <button
          type="button"
          onClick={handleSignOut}
          title={collapsed && !isMobile ? 'Sign out' : undefined}
          className={`mt-1 flex min-h-[40px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 ${
            collapsed && !isMobile ? 'justify-center px-2' : ''
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign out</span>}
        </button>

        {(!collapsed || isMobile) && (
          <div className="mt-3 border-t border-slate-100 px-2 pt-3">
            <p className="font-display text-[11px] font-semibold tracking-wide text-slate-500">
              KOASTA TECHNOLOGIES
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              A product of KOASTA Technologies.
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200 bg-white transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 border-r border-slate-200 bg-white">
            <SidebarContent isMobile />
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb/Title — Command Trigger — Primary Action */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline">PrimeMeet</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <h1 className="truncate font-display text-base font-semibold text-slate-900">
                {pageTitle}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Open quick command palette"
            className="hidden items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-700 md:inline-flex"
          >
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <span>Search meetings or commands...</span>
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
              ⌘K
            </kbd>
          </button>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Search meetings"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 md:hidden"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              <span>New Meeting</span>
            </button>
          </div>
        </header>

        {/* Active Reminder Notification Banner */}
        {activeReminderAlert && (
          <div
            role="status"
            className="border-b border-indigo-200 bg-indigo-50 px-4 py-2.5 sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 text-sm">
              <div className="flex min-w-0 items-center gap-2.5 text-indigo-950">
                <Bell className="h-4 w-4 shrink-0 text-indigo-600" />
                <p className="truncate">
                  <span className="font-medium">Reminder:</span> {activeReminderAlert.title} with{' '}
                  {activeReminderAlert.clientCompany} at{' '}
                  <span className="font-mono tabular-nums">
                    {formatTimeDisplay(activeReminderAlert.startTime)}
                  </span>{' '}
                  ({formatReminderLabel(activeReminderAlert.reminderMinutes)})
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedMeeting(activeReminderAlert)}
                  className="text-xs font-medium text-indigo-700 underline-offset-2 hover:underline"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={dismissReminderAlert}
                  aria-label="Dismiss reminder alert"
                  className="rounded p-1 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>

        <footer className="border-t border-slate-200/80 bg-white/60 px-4 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <p>PrimeMeet · A product of KOASTA Technologies.</p>
            <p>© 2026 KOASTA Technologies. All rights reserved.</p>
          </div>
        </footer>
      </div>
    </div>
  );
}

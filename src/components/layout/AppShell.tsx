import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { DEFAULT_PROFILE_AVATAR } from '../../data/sampleData';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  formatReminderLabel,
  formatTimeDisplay,
  sanitizeAvatarUrl,
} from '../../utils/meetingUtils';
import { PrimeMeetLogo } from '../brand/PrimeMeetLogo';
import { IosInstallModal } from '../pwa/IosInstallModal';
import { PWAInstallBanner } from '../pwa/PWAInstallBanner';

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
  const { resolvedTheme, toggleLightDark } = useTheme();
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

  const isOnline = useOnlineStatus();
  const {
    isInstalled,
    canNativeInstall,
    isIosSafari,
    platformLabel,
    showInstallBanner,
    iosGuideOpen,
    setIosGuideOpen,
    promptInstall,
    dismissBanner,
  } = usePWAInstall();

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

  const handleInstallAction = async () => {
    await promptInstall();
  };

  const SidebarContent = ({ isMobile = false }: { isMobile?: boolean }) => (
    <div className="glass-sidebar flex h-full flex-col justify-between">
      <div>
        <div
          className={`flex h-16 items-center border-b border-slate-200/80 px-4 dark:border-slate-700/70 ${
            collapsed && !isMobile ? 'justify-center' : 'justify-between'
          }`}
        >
          {collapsed && !isMobile ? (
            <PrimeMeetLogo variant="mark" size="sm" />
          ) : (
            <PrimeMeetLogo variant="full" size="sm" />
          )}

          {!isMobile && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-3">
          {(!collapsed || isMobile) && (
            <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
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
                    `flex min-h-[42px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      collapsed && !isMobile ? 'justify-center px-2' : ''
                    } ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {(!collapsed || isMobile) && <span>{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>

          {!isInstalled && (canNativeInstall || isIosSafari) && (!collapsed || isMobile) && (
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                void handleInstallAction();
              }}
              className="mt-4 flex min-h-[40px] w-full items-center gap-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/80 px-3 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Install PrimeMeet App</span>
            </button>
          )}
        </div>
      </div>

      <div className="border-t border-slate-200/80 p-3 dark:border-slate-700/70">
        <NavLink
          to="/settings"
          onClick={() => setMobileNavOpen(false)}
          title={collapsed && !isMobile ? `${displayName} · Profile & Settings` : 'Profile & Settings'}
          className={`flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/70 ${
            collapsed && !isMobile ? 'justify-center' : ''
          }`}
        >
          {!avatarFailed && avatarSrc ? (
            <img
              src={avatarSrc}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
              {initials || 'EV'}
            </div>
          )}

          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                {displayName}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{displayRole}</p>
            </div>
          )}
        </NavLink>

        <button
          type="button"
          onClick={handleSignOut}
          title={collapsed && !isMobile ? 'Sign out' : undefined}
          className={`mt-1 flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white ${
            collapsed && !isMobile ? 'justify-center px-2' : ''
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign out</span>}
        </button>

        {(!collapsed || isMobile) && (
          <div className="mt-3 border-t border-slate-200/70 px-2 pt-3 dark:border-slate-700/60">
            <p className="font-display text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              KOASTA TECHNOLOGIES
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
              A product of KOASTA Technologies.
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200/80 transition-[width] duration-200 lg:block dark:border-slate-800 ${
          collapsed ? 'w-[72px]' : 'w-[252px]'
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
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-68 border-r border-slate-200/80 dark:border-slate-700/70">
            <SidebarContent isMobile />
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Compact on mobile (56px), Desktop (64px) */}
        <header className="glass-header sticky top-0 z-30 flex h-14 items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] sm:h-16 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline dark:text-slate-500">PrimeMeet</span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
              <h1 className="truncate font-display text-base font-semibold text-slate-900 dark:text-white">
                {pageTitle}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Open quick command palette"
            className="hidden items-center gap-3 rounded-xl border border-slate-200/90 bg-white/75 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-700 md:inline-flex dark:border-slate-700/80 dark:bg-slate-800/75 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-200"
          >
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <span>Search meetings or commands...</span>
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              ⌘K
            </kbd>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Search meetings"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 md:hidden dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleLightDark}
              aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white/70 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 sm:px-4 sm:text-sm dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden xs:inline sm:inline">New Meeting</span>
              <span className="sm:hidden">New</span>
            </button>
          </div>
        </header>

        {/* Offline Connectivity Banner */}
        {!isOnline && (
          <div
            role="status"
            className="border-b border-amber-300/70 bg-amber-50/90 px-4 py-2 text-xs font-medium text-amber-900 backdrop-blur-sm sm:px-6 lg:px-8 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-200"
          >
            <div className="mx-auto flex max-w-6xl items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>
                You are offline. Viewing cached workspace shell — live sync resumes automatically when connected.
              </span>
            </div>
          </div>
        )}

        {/* Smart PWA Install Banner */}
        <PWAInstallBanner
          visible={showInstallBanner}
          isIosSafari={isIosSafari}
          platformLabel={platformLabel}
          onInstall={() => void handleInstallAction()}
          onDismiss={dismissBanner}
        />

        {/* Active Reminder Notification Banner */}
        {activeReminderAlert && (
          <div
            role="status"
            className="border-b border-indigo-200/80 bg-indigo-50/90 px-4 py-2.5 backdrop-blur-sm sm:px-6 lg:px-8 dark:border-indigo-500/30 dark:bg-indigo-950/60"
          >
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 text-sm">
              <div className="flex min-w-0 items-center gap-2.5 text-indigo-950 dark:text-indigo-100">
                <Bell className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <p className="truncate">
                  <span className="font-semibold">Reminder:</span> {activeReminderAlert.title} with{' '}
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
                  className="text-xs font-semibold text-indigo-700 underline-offset-2 hover:underline dark:text-indigo-300"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={dismissReminderAlert}
                  aria-label="Dismiss reminder alert"
                  className="rounded p-1 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:py-8 lg:pb-8">
          {children}
        </main>

        <footer className="hidden border-t border-slate-200/70 bg-white/50 px-4 py-4 backdrop-blur-xs sm:px-6 lg:block lg:px-8 dark:border-slate-800/80 dark:bg-slate-950/40">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between dark:text-slate-400">
            <p>PrimeMeet · A product of KOASTA Technologies.</p>
            <p>© 2026 KOASTA Technologies. All rights reserved.</p>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar (App-like Standalone Feel, >= 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="glass-header fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-slate-200/80 px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:hidden dark:border-slate-800"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex min-h-[44px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <IosInstallModal open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  LayoutDashboard,
  ListTodo,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  filterMeetings,
  formatDateDisplay,
  formatTimeDisplay,
  getCategoryStyle,
} from '../../utils/meetingUtils';

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Navigation' | 'Meetings';
  title: string;
  subtitle?: string;
  dotColor?: string;
  run: () => void;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const {
    meetings,
    commandPaletteOpen,
    setCommandPaletteOpen,
    openCreateModal,
    setSelectedMeeting,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim().toLowerCase();

    const staticItems: PaletteItem[] = [
      {
        id: 'action-new-meeting',
        group: 'Actions',
        title: 'Schedule new meeting',
        subtitle: 'Open meeting creation form',
        run: () => {
          setCommandPaletteOpen(false);
          openCreateModal();
        },
      },
      {
        id: 'nav-dashboard',
        group: 'Navigation',
        title: 'Go to Dashboard',
        subtitle: "Today's schedule & upcoming timeline",
        run: () => {
          setCommandPaletteOpen(false);
          navigate('/dashboard');
        },
      },
      {
        id: 'nav-calendar',
        group: 'Navigation',
        title: 'Go to Calendar',
        subtitle: 'Month, week, and day schedule views',
        run: () => {
          setCommandPaletteOpen(false);
          navigate('/calendar');
        },
      },
      {
        id: 'nav-meetings',
        group: 'Navigation',
        title: 'Go to Meetings Directory',
        subtitle: 'Search & filter all client meetings',
        run: () => {
          setCommandPaletteOpen(false);
          navigate('/meetings');
        },
      },
      {
        id: 'nav-settings',
        group: 'Navigation',
        title: 'Go to Settings & Security',
        subtitle: 'Profile, theme, push alerts, password & exports',
        run: () => {
          setCommandPaletteOpen(false);
          navigate('/settings');
        },
      },
    ];

    const matchingStatic = trimmed
      ? staticItems.filter(
          (item) =>
            item.title.toLowerCase().includes(trimmed) ||
            (item.subtitle?.toLowerCase().includes(trimmed) ?? false)
        )
      : staticItems;

    const matchingMeetings = filterMeetings(meetings, {
      search: query,
      category: 'All',
      status: 'All',
    })
      .slice(0, 6)
      .map<PaletteItem>((m) => ({
        id: `mtg-${m.id}`,
        group: 'Meetings',
        title: m.title,
        subtitle: `${m.clientCompany} · ${formatDateDisplay(m.date)} · ${formatTimeDisplay(m.startTime)}`,
        dotColor: getCategoryStyle(m.category).dotColor,
        run: () => {
          setCommandPaletteOpen(false);
          setSelectedMeeting(m);
        },
      }));

    return [...matchingStatic, ...matchingMeetings];
  }, [query, meetings, navigate, openCreateModal, setCommandPaletteOpen, setSelectedMeeting]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setCommandPaletteOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));
      return;
    }
    if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].run();
    }
  };

  const getIcon = (item: PaletteItem) => {
    if (item.id === 'action-new-meeting') return <Plus className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
    if (item.id === 'nav-dashboard') return <LayoutDashboard className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
    if (item.id === 'nav-calendar') return <Calendar className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
    if (item.id === 'nav-meetings') return <ListTodo className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
    if (item.id === 'nav-settings') return <Settings className="h-4 w-4 text-slate-500 dark:text-slate-400" />;
    return (
      <span
        className="h-2.5 w-2.5 rounded-xs"
        style={{ backgroundColor: item.dotColor || '#4F46E5' }}
        aria-hidden="true"
      />
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-[12vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onKeyDown={handleKeyDown}
    >
      <div
        className="fixed inset-0"
        onClick={() => setCommandPaletteOpen(false)}
        aria-hidden="true"
      />

      <div className="glass-modal pm-animate-in relative z-10 w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search meetings, clients, or jump to a command..."
            aria-label="Command palette search"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            aria-label="Close command palette"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching commands or meetings.
            </p>
          ) : (
            <ul>
              {items.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={item.run}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-slate-100/90 dark:bg-slate-800/80'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-6 w-6 shrink-0 items-center justify-center">
                          {getIcon(item)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {item.title}
                          </p>
                          {item.subtitle && (
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        {item.group}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/70 bg-slate-50/80 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
          <span>Use ↑↓ to navigate · Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Ambulance,
  Bell,
  ClipboardList,
  Cpu,
  FileText,
  Inbox,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Radio,
  Search,
  Send,
  UserCog,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ROLE_LABEL, useAuth } from '@/context/AuthContext';
import { socket } from '@/services/socketClient';
import type { AppNotification, ConnectionState, Role } from '@/types';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const NAV: Record<Role, NavItem[]> = {
  clinic: [
    { to: '/clinic', label: 'Clinic Overview', icon: LayoutDashboard, end: true },
    { to: '/clinic/monitoring', label: 'Patient Monitoring', icon: Activity },
    { to: '/clinic/register', label: 'Patient Registration', icon: UserPlus },
    { to: '/clinic/patients', label: 'Patient Records', icon: ClipboardList },
    { to: '/clinic/transfer', label: 'Patient Transfer', icon: Send },
    { to: '/clinic/alerts', label: 'Emergency Alerts', icon: Bell },
    { to: '/clinic/referrals', label: 'Referrals', icon: FileText },
  ],
  ambulance: [{ to: '/ambulance', label: 'Ambulance Dashboard', icon: Ambulance, end: true }],
  hospital: [
    { to: '/hospital', label: 'Hospital Overview', icon: LayoutDashboard, end: true },
    { to: '/hospital/incoming', label: 'Incoming Patients', icon: Inbox },
    { to: '/hospital/queue', label: 'Queue Management', icon: ListOrdered },
    { to: '/hospital/referrals', label: 'Referrals', icon: FileText },
  ],
  doctor: [
    { to: '/doctor', label: 'Doctor Overview', icon: LayoutDashboard, end: true },
    { to: '/doctor/patients', label: 'My Patients', icon: ClipboardList },
    { to: '/doctor/queue', label: 'Hospital Queue', icon: ListOrdered },
    { to: '/doctor/referrals', label: 'Referrals', icon: FileText },
  ],
  admin: [
    { to: '/admin', label: 'Admin Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'User Management', icon: UserCog },
    { to: '/admin/devices', label: 'Device Management', icon: Cpu },
    { to: '/admin/logs', label: 'System Logs', icon: FileText },
  ],
};

const SEARCH_TARGET: Partial<Record<Role, { path: string; placeholder: string }>> = {
  clinic: { path: '/clinic/patients', placeholder: 'Search patients…' },
  hospital: { path: '/hospital/queue', placeholder: 'Search token or patient…' },
  admin: { path: '/admin/users', placeholder: 'Search users…' },
};

function ConnectionDot() {
  const [state, setState] = useState<ConnectionState>('disconnected');
  useEffect(() => socket.onLifecycle(setState), []);
  return (
    <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium sm:flex">
      <span
        className={`h-2 w-2 rounded-full ${
          state === 'connected' ? 'animate-pulse bg-emerald-500' : state === 'connecting' ? 'bg-amber-500' : 'bg-slate-400'
        }`}
      />
      <span className="text-slate-600">
        Realtime: {state === 'connected' ? 'live' : state === 'connecting' ? 'connecting' : 'offline'}
      </span>
      <Radio className="h-3.5 w-3.5 text-slate-400" />
    </div>
  );
}

function NotificationBell() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<AppNotification | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = socket.on('notification', (n) => {
      setItems((prev) => [n, ...prev].slice(0, 20));
      setUnread((u) => u + 1);
      setToast(n);
    });
    return off;
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o);
          setUnread(0);
        }}
        className="relative rounded-lg border border-slate-200 bg-white p-2 text-navy-800 hover:bg-slate-50"
        aria-label="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-card">
          <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-navy-900">Notifications</p>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-500">Nothing new. Transfer and status alerts appear here live.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-auto">
              {items.map((n) => (
                <li key={n.id} className="px-4 py-3">
                  <p className="text-sm font-medium text-navy-950">{n.title}</p>
                  <p className="text-xs text-slate-600">{n.message}</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">{new Date(n.ts).toLocaleTimeString()}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {toast && (
        <div className="fixed right-4 top-16 z-50 w-80 rounded-xl border border-teal-200 bg-white p-4 shadow-card">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-navy-950">{toast.title}</p>
              <p className="mt-0.5 text-xs text-slate-600">{toast.message}</p>
            </div>
            <button onClick={() => setToast(null)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AppLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => setOpen(false), [location.pathname]);

  if (!user) return null;
  const items = NAV[user.role];
  const searchTarget = SEARCH_TARGET[user.role];
  const current = [...items]
    .sort((a, b) => b.to.length - a.to.length)
    .find((i) => location.pathname === i.to || location.pathname.startsWith(`${i.to}/`));

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!searchTarget) return;
    navigate(`${searchTarget.path}${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-950">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/15 ring-1 ring-teal-400/40">
          <Activity className="h-5 w-5 text-teal-300" />
        </span>
        <div>
          <p className="text-sm font-semibold text-white">RuralCare</p>
          <p className="text-[11px] text-navy-300">{ROLE_LABEL[user.role]}</p>
        </div>
      </div>
      <nav className="mt-2 flex-1 space-y-1 px-3">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-white/10 text-white ring-1 ring-inset ring-white/10'
                  : 'text-navy-200 hover:bg-white/5 hover:text-white'
              }`
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 px-5 py-4">
        <p className="text-[11px] leading-relaxed text-navy-300">Hackathon build: HC02 · HC18 · HC21</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64">{sidebar}</div>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-navy-800 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-sm font-semibold text-navy-950 sm:text-base">{current?.label ?? 'RuralCare'}</h1>
          </div>

          {searchTarget && (
            <form onSubmit={submitSearch} className="hidden max-w-xs flex-1 md:block">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchTarget.placeholder}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-navy-950 focus:border-teal-500 focus:bg-white focus:outline-none"
                />
              </div>
            </form>
          )}

          <div className="flex items-center gap-2">
            <ConnectionDot />
            <NotificationBell />
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-2 pr-1">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-50 text-teal-700">
                <Users className="h-4 w-4" />
              </span>
              <div className="hidden text-left leading-tight sm:block">
                <p className="text-xs font-medium text-navy-950">{user.full_name}</p>
                <p className="text-[10px] text-slate-500">{user.organization ?? ROLE_LABEL[user.role]}</p>
              </div>
              <button
                onClick={signOut}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

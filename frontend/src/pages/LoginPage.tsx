import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowLeft, HeartPulse, Hospital, LogIn, Radio, Ambulance, ShieldCheck } from 'lucide-react';
import Logo from '@/components/Logo';
import { ROLE_HOME, ROLE_LABEL, useAuth } from '@/context/AuthContext';
import type { Role } from '@/types';

const DEMO: Array<{ role: Role; username: string; password: string }> = [
  { role: 'clinic', username: 'clinic1', password: 'clinic123' },
  { role: 'ambulance', username: 'ambulance1', password: 'ambulance123' },
  { role: 'hospital', username: 'hospital1', password: 'hospital123' },
  { role: 'admin', username: 'admin1', password: 'admin123' },
  { role: 'doctor', username: 'doctor1', password: 'doctor123' },
];

const HIGHLIGHTS = [
  { icon: HeartPulse, text: 'Affordable IoT patient monitoring at the clinic' },
  { icon: Ambulance, text: 'Transfer requests and ambulance status in one place' },
  { icon: Hospital, text: 'Hospitals prepared before the patient arrives' },
];

export default function LoginPage() {
  const { user, signIn } = useAuth();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    // Only go back to the requested page if it belongs to this user's console.
    const target = from && from.startsWith(ROLE_HOME[user.role]) ? from : ROLE_HOME[user.role];
    return <Navigate to={target} replace />;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-navy-950 transition-colors placeholder:text-slate-400 focus:border-teal-500 focus:outline-none';

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-2">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_90%_0%,rgba(20,184,166,0.28),transparent),radial-gradient(50%_40%_at_0%_100%,rgba(56,189,248,0.18),transparent)]" />
        <Link to="/" aria-label="RuralCare home" className="relative w-fit">
          <Logo tone="light" />
        </Link>

        <div className="relative max-w-md">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-teal-200">
            <Radio className="h-3.5 w-3.5" /> Connecting Rural Clinics, Ambulances and Hospitals
          </span>
          <h2 className="mt-5 font-display text-4xl font-extrabold leading-tight tracking-tight">
            Connected healthcare, from the village clinic to the hospital.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-navy-200">
            RuralCare is an IoT-based smart healthcare and hospital coordination platform: patient monitoring, advance information
            sharing and digital hospital queues in one place.
          </p>
          <ul className="mt-8 space-y-3">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-navy-100">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-teal-300">
                  <Icon className="h-4 w-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-xs text-navy-300">
          <ShieldCheck className="h-4 w-4 text-teal-300" /> Hackathon prototype · HC02 · HC18 · HC21
        </p>
      </aside>

      {/* Form panel */}
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md animate-fade-up space-y-6">
          <div className="flex items-center justify-between lg:hidden">
            <Link to="/" aria-label="RuralCare home">
              <Logo />
            </Link>
          </div>
          <Link to="/" className="hidden w-fit items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-navy-900 lg:inline-flex">
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>

          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-navy-900">Sign in to your console</h1>
            <p className="mt-1 text-sm text-slate-500">You will be taken to the dashboard for your role.</p>
          </div>

          <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
            <div>
              <label htmlFor="username" className="mb-1.5 block text-xs font-medium text-navy-900">
                Username
              </label>
              <input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-navy-900">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy || !username || !password} className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0">
              <LogIn className="h-4 w-4" /> {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-900">Demo accounts (hackathon prototype, not production credentials)</p>
            <p className="mt-0.5 text-[11px] text-amber-800">
              Created automatically on the first backend start. Disable with SEED_DEMO_USERS=false.
            </p>
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {DEMO.map((d) => (
                <li key={d.username}>
                  <button
                    type="button"
                    onClick={() => {
                      setUsername(d.username);
                      setPassword(d.password);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-left text-xs transition-colors hover:bg-amber-100"
                  >
                    <span>
                      <strong className="block text-amber-900">{ROLE_LABEL[d.role]}</strong>
                      <span className="text-amber-800">{d.username}</span>
                    </span>
                    <span className="font-medium text-amber-900">Fill</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>
    </div>
  );
}

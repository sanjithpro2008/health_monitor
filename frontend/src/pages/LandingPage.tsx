import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Ambulance,
  ArrowRight,
  Bell,
  ClipboardList,
  Cpu,
  Droplets,
  HeartPulse,
  Hospital,
  ListOrdered,
  MapPin,
  Menu,
  Radio,
  Send,
  ShieldCheck,
  Stethoscope,
  Thermometer,
  Timer,
  UserPlus,
  Users,
  Wifi,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import Logo from '@/components/Logo';
import Reveal from '@/components/Reveal';
import { ROLE_HOME, useAuth } from '@/context/AuthContext';

const NAV_LINKS: Array<[string, string]> = [
  ['Home', '#home'],
  ['Features', '#features'],
  ['How It Works', '#how-it-works'],
  ['Our Technology', '#technology'],
  ['About', '#about'],
];

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function Navbar({ dashboardTo }: { dashboardTo: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const { user } = useAuth();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled || open ? 'border-b border-slate-200/70 bg-white/80 shadow-card backdrop-blur-md' : 'border-b border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a href="#home" aria-label="RuralCare home">
          <Logo />
        </a>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {NAV_LINKS.map(([label, href]) => (
            <a key={href} href={href} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-navy-50 hover:text-navy-900">
              {label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          <Link to={user ? dashboardTo : '/login'} className="rounded-lg px-3 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-navy-50">
            {user ? 'Dashboard' : 'Login'}
          </Link>
          <Link to="/login" className="btn-primary !px-4 !py-2">
            Get Started
          </Link>
        </div>
        <button
          onClick={() => setOpen((o) => !o)}
          className="rounded-lg border border-slate-200 bg-white p-2 text-navy-900 md:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      <div className={`grid overflow-hidden transition-all duration-300 md:hidden ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="min-h-0">
          <nav className="space-y-1 px-4 pb-4" aria-label="Mobile">
            {NAV_LINKS.map(([label, href]) => (
              <a key={href} href={href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-navy-900 hover:bg-navy-50">
                {label}
              </a>
            ))}
            <div className="flex gap-2 pt-2">
              <Link to={user ? dashboardTo : '/login'} className="btn-ghost flex-1 !py-2.5">
                {user ? 'Dashboard' : 'Login'}
              </Link>
              <Link to="/login" className="btn-primary flex-1 !py-2.5">
                Get Started
              </Link>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Hero visual: layered illustrative dashboard (sample values only)    */
/* ------------------------------------------------------------------ */

const ECG_BEAT = Array.from({ length: 6 }, (_, i) => {
  const x = i * 100;
  return `${x},60 ${x + 30},60 ${x + 38},52 ${x + 46},60 ${x + 60},60 ${x + 66},66 ${x + 72},14 ${x + 78},98 ${x + 84},60 ${x + 100},60`;
}).join(' ');

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[560px]" aria-hidden="true">
      <div className="absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-teal-100/70 via-sky-100/50 to-transparent blur-2xl" />

      {/* Main monitoring card */}
      <div className="relative rounded-2xl border border-slate-200 bg-white p-5 shadow-float">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-navy-900">Patient monitoring</p>
            <p className="text-xs text-slate-500">Sample patient · illustrative preview</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping-soft rounded-full bg-emerald-400" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Realtime link
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          {[
            { label: 'Heart rate', value: '72', unit: 'bpm', icon: HeartPulse, tone: 'text-rose-500 bg-rose-50' },
            { label: 'Est. SpO₂', value: '97', unit: '%', icon: Droplets, tone: 'text-sky-600 bg-sky-50' },
            { label: 'Temp', value: '36.8', unit: '°C', icon: Thermometer, tone: 'text-amber-600 bg-amber-50' },
          ].map((v) => (
            <div key={v.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${v.tone}`}>
                <v.icon className="h-4 w-4" />
              </span>
              <p className="mt-2 text-xl font-bold tabular-nums text-navy-900">
                {v.value}
                <span className="ml-0.5 text-xs font-medium text-slate-500">{v.unit}</span>
              </p>
              <p className="text-[11px] text-slate-500">{v.label}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 overflow-hidden rounded-xl bg-navy-900 p-3">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-teal-200">
            <span>ECG · AD8232</span>
            <span className="rounded bg-white/10 px-1.5 py-0.5">Sample trace</span>
          </div>
          <svg viewBox="0 0 600 120" className="h-24 w-full" preserveAspectRatio="none">
            <polyline points={ECG_BEAT} fill="none" stroke="#14b8a6" strokeOpacity="0.25" strokeWidth="2" />
            <polyline
              points={ECG_BEAT}
              fill="none"
              stroke="#5eead4"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="220 380"
              className="animate-ecg-scroll"
            />
          </svg>
        </div>
      </div>

      {/* Floating transfer notification */}
      <div className="absolute -right-3 -top-6 w-56 animate-float rounded-xl border border-slate-200 bg-white p-3 shadow-lift sm:-right-8">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
            <Bell className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-navy-900">Patient transfer sent</p>
            <p className="text-[11px] text-slate-500">District Hospital notified · ETA 25 min</p>
          </div>
        </div>
      </div>

      {/* Floating connection card */}
      <div className="absolute -bottom-8 -left-3 w-64 animate-float-slow rounded-xl border border-slate-200 bg-white p-3 shadow-lift sm:-left-8">
        <p className="mb-2 text-[11px] font-semibold text-navy-900">Clinic → Ambulance → Hospital</p>
        <svg viewBox="0 0 240 40" className="h-10 w-full">
          <line x1="22" y1="20" x2="120" y2="20" stroke="#14b8a6" strokeWidth="2" strokeDasharray="5 5" className="animate-dash-flow" />
          <line x1="120" y1="20" x2="218" y2="20" stroke="#38bdf8" strokeWidth="2" strokeDasharray="5 5" className="animate-dash-flow" />
          <circle cx="20" cy="20" r="9" fill="#102a43" />
          <circle cx="120" cy="20" r="9" fill="#14b8a6" />
          <circle cx="220" cy="20" r="9" fill="#38bdf8" />
        </svg>
        <div className="flex justify-between text-[10px] text-slate-500">
          <span>Clinic</span>
          <span>Ambulance</span>
          <span>Hospital</span>
        </div>
      </div>
    </div>
  );
}

function Hero({ dashboardTo }: { dashboardTo: string }) {
  return (
    <section id="home" className="relative overflow-hidden pt-28 sm:pt-32">
      <div className="absolute inset-x-0 top-0 -z-10 h-[640px] bg-[radial-gradient(60%_60%_at_80%_0%,rgba(20,184,166,0.12),transparent),radial-gradient(50%_50%_at_0%_20%,rgba(56,189,248,0.10),transparent)]" />
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 pb-24 sm:px-6 lg:grid-cols-2 lg:gap-10 lg:px-8">
        <div className="animate-fade-up">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700">
            <Zap className="h-3.5 w-3.5" /> IoT-based smart healthcare coordination
          </span>
          <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.1] tracking-tight text-navy-900 sm:text-5xl lg:text-[3.4rem]">
            Bridging the Gap Between Rural Healthcare and Emergency Care.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            RuralCare connects rural clinics, ambulances and hospitals through affordable IoT-based patient monitoring, real-time health
            information sharing and intelligent hospital queue management.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#features" className="btn-primary">
              Explore RuralCare <ArrowRight className="h-4 w-4" />
            </a>
            <Link to={dashboardTo} className="btn-ghost">
              Access Dashboard
            </Link>
          </div>
          <p className="mt-8 flex items-center gap-2 text-sm font-medium text-slate-500">
            <ShieldCheck className="h-4 w-4 text-teal-600" /> Connected Healthcare. Better Coordination. Faster Response.
          </p>
        </div>
        <div className="animate-fade-up [animation-delay:150ms]">
          <HeroVisual />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Shared section pieces                                               */
/* ------------------------------------------------------------------ */

function SectionHeading({ title, kicker }: { title: string; kicker?: string }) {
  return (
    <Reveal className="mx-auto max-w-3xl text-center">
      {kicker && <p className="mb-2 text-sm font-semibold text-teal-600">{kicker}</p>}
      <h2 className="font-display text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">{title}</h2>
    </Reveal>
  );
}

function IconTile({ icon: Icon, tone = 'teal' }: { icon: LucideIcon; tone?: 'teal' | 'navy' | 'sky' }) {
  const tones = { teal: 'bg-teal-50 text-teal-600', navy: 'bg-navy-50 text-navy-700', sky: 'bg-sky-50 text-sky-600' };
  return (
    <span className={`flex h-11 w-11 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110 ${tones[tone]}`}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

const cardBase =
  'group rounded-2xl border border-slate-200 bg-white p-6 shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift';

/* ------------------------------------------------------------------ */
/* Problem + solution                                                  */
/* ------------------------------------------------------------------ */

const PROBLEMS: Array<{ icon: LucideIcon; title: string; points: string[] }> = [
  {
    icon: Stethoscope,
    title: 'Limited Patient Monitoring',
    points: ['Rural clinics often lack affordable patient monitoring equipment.', 'Basic patient readings are difficult to monitor and share.'],
  },
  {
    icon: Timer,
    title: 'Delayed Hospital Coordination',
    points: ['Hospitals may receive patient information only after ambulance arrival.', 'This limits preparation time.'],
  },
  {
    icon: ListOrdered,
    title: 'Unorganized Hospital Queues',
    points: ['Manual token systems can create confusion and longer waiting times.', 'Patient flow is difficult to manage efficiently.'],
  },
];

function Problems() {
  return (
    <section className="py-20 sm:py-24" aria-labelledby="problem-title">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading title="Healthcare Should Not Depend on Location." kicker="The challenge" />
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {PROBLEMS.map((p, i) => (
            <Reveal key={p.title} delay={i * 100}>
              <article className={`${cardBase} h-full`}>
                <IconTile icon={p.icon} tone="navy" />
                <h3 className="mt-4 text-lg font-bold text-navy-900">{p.title}</h3>
                <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-600">
                  {p.points.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                      {t}
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const SOLUTIONS: Array<{ icon: LucideIcon; title: string; text: string; chips: string[]; tone: 'teal' | 'sky' | 'navy' }> = [
  {
    icon: HeartPulse,
    title: 'Smart Patient Monitoring',
    text: 'Monitor heart rate, estimated SpO₂, ECG signals and contact temperature using affordable IoT hardware.',
    chips: ['MAX30102', 'AD8232 ECG', 'DS18B20', 'ESP32 connectivity'],
    tone: 'teal',
  },
  {
    icon: Send,
    title: 'Advance Patient Information Sharing',
    text: 'Share available patient details and health readings with hospitals before ambulance arrival.',
    chips: ['Patient transfer requests', 'Ambulance status', 'Hospital notifications', 'Estimated arrival information'],
    tone: 'sky',
  },
  {
    icon: ListOrdered,
    title: 'Digital Hospital Queue',
    text: 'Organize patient tokens, waiting lists and consultations through a centralized hospital dashboard.',
    chips: ['Digital tokens', 'Waiting list', 'Current patient', 'Queue updates'],
    tone: 'navy',
  },
];

function Solutions() {
  return (
    <section id="features" className="bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading title="One Connected Platform. Three Healthcare Solutions." kicker="Features" />
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {SOLUTIONS.map((s, i) => (
            <Reveal key={s.title} delay={i * 120}>
              <article className={`${cardBase} flex h-full flex-col bg-gradient-to-b from-white to-slate-50/60`}>
                <IconTile icon={s.icon} tone={s.tone} />
                <h3 className="mt-4 text-lg font-bold text-navy-900">{s.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{s.text}</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {s.chips.map((c) => (
                    <span key={c} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-navy-700">
                      {c}
                    </span>
                  ))}
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* How it works                                                        */
/* ------------------------------------------------------------------ */

const STEPS: Array<{ icon: LucideIcon; title: string }> = [
  { icon: UserPlus, title: 'Patient Registration' },
  { icon: Activity, title: 'IoT Health Monitoring' },
  { icon: Send, title: 'Patient Transfer Request' },
  { icon: Ambulance, title: 'Ambulance Transportation' },
  { icon: Hospital, title: 'Hospital Receives Patient Information' },
  { icon: ClipboardList, title: 'Digital Queue and Consultation' },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading title="From Rural Clinic to Hospital – One Connected Journey." kicker="How it works" />
        <ol className="relative mt-14 grid gap-8 lg:grid-cols-6 lg:gap-4">
          {/* connector: horizontal on desktop, vertical on mobile */}
          <svg className="absolute left-[1.35rem] top-6 hidden h-[calc(100%-3rem)] w-1 max-lg:block" aria-hidden="true">
            <line x1="2" y1="0" x2="2" y2="100%" stroke="#14b8a6" strokeWidth="2" strokeDasharray="6 6" className="animate-dash-flow" />
          </svg>
          <svg className="absolute left-[8%] top-6 hidden h-1 w-[84%] lg:block" aria-hidden="true">
            <line x1="0" y1="2" x2="100%" y2="2" stroke="#14b8a6" strokeWidth="2" strokeDasharray="6 6" className="animate-dash-flow" />
          </svg>
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 90} className="relative flex gap-4 lg:flex-col lg:items-center lg:text-center">
              <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-teal-500 bg-white text-teal-600 shadow-card">
                <s.icon className="h-5 w-5" />
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900 text-[10px] font-bold text-white">
                  {i + 1}
                </span>
              </span>
              <p className="pt-2 text-sm font-semibold text-navy-900 lg:pt-3">{s.title}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Technology                                                          */
/* ------------------------------------------------------------------ */

const HARDWARE: Array<[string, string, LucideIcon]> = [
  ['ESP32', 'Wi-Fi microcontroller', Cpu],
  ['MAX30102', 'Heart rate and SpO₂', HeartPulse],
  ['AD8232', 'ECG front end', Activity],
  ['DS18B20', 'Contact temperature', Thermometer],
];
const SOFTWARE: Array<[string, string]> = [
  ['React', 'User interface'],
  ['TypeScript', 'Typed frontend and backend'],
  ['Node.js', 'Runtime'],
  ['Express.js', 'REST API'],
  ['WebSockets', 'Realtime updates'],
  ['SQLite', 'Database'],
  ['Wi-Fi', 'Device connectivity'],
  ['Leaflet & OpenStreetMap', 'Maps'],
];

function Technology() {
  return (
    <section id="technology" className="bg-navy-900 py-20 text-white sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="mb-2 text-sm font-semibold text-teal-300">Our technology</p>
          <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Technology Behind RuralCare.</h2>
        </Reveal>
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <Reveal>
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-teal-300">Hardware</h3>
            <div className="grid grid-cols-2 gap-3">
              {HARDWARE.map(([name, desc, Icon]) => (
                <div key={name} className="rounded-xl border border-white/10 bg-white/5 p-4 transition duration-300 hover:-translate-y-0.5 hover:bg-white/10">
                  <Icon className="h-5 w-5 text-teal-300" />
                  <p className="mt-3 font-semibold">{name}</p>
                  <p className="text-xs text-navy-200">{desc}</p>
                </div>
              ))}
            </div>
          </Reveal>
          <Reveal delay={120}>
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-teal-300">Software</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {SOFTWARE.map(([name, desc]) => (
                <div key={name} className="rounded-xl border border-white/10 bg-white/5 p-4 transition duration-300 hover:-translate-y-0.5 hover:bg-white/10">
                  <p className="text-sm font-semibold">{name}</p>
                  <p className="mt-0.5 text-xs text-navy-200">{desc}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Impact (intended benefits, no invented statistics)                  */
/* ------------------------------------------------------------------ */

const IMPACT: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: Stethoscope, title: 'Affordable patient monitoring', text: 'Low-cost sensors for basic vital signs in rural clinics.' },
  { icon: Radio, title: 'Faster information sharing', text: 'Hospitals can see patient details before arrival.' },
  { icon: MapPin, title: 'Better ambulance coordination', text: 'Clear transfer status shared with clinic and hospital.' },
  { icon: Users, title: 'Organized hospital operations', text: 'Digital tokens and a single queue view for staff.' },
];

function Impact() {
  return (
    <section id="about" className="py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading title="Building a More Connected Healthcare Ecosystem." kicker="About" />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {IMPACT.map((x, i) => (
            <Reveal key={x.title} delay={i * 90}>
              <div className={`${cardBase} h-full`}>
                <IconTile icon={x.icon} />
                <h3 className="mt-4 font-bold text-navy-900">{x.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{x.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">These are intended benefits of the platform, not measured results.</p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* CTA + footer                                                        */
/* ------------------------------------------------------------------ */

function FinalCta({ dashboardTo }: { dashboardTo: string }) {
  return (
    <section className="px-4 pb-20 sm:px-6 lg:px-8">
      <Reveal className="mx-auto max-w-5xl overflow-hidden rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-teal-700 px-6 py-14 text-center text-white shadow-float sm:px-12">
        <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Let’s Make Healthcare More Connected.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-navy-100">
          Bringing patient monitoring, emergency coordination and hospital management together in one platform.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/login" className="btn-teal">
            Get Started
          </Link>
          <Link
            to={dashboardTo}
            className="inline-flex items-center justify-center rounded-xl border border-white/30 px-5 py-3 text-sm font-semibold text-white transition duration-200 hover:-translate-y-0.5 hover:bg-white/10"
          >
            Explore Dashboard
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      <ul className="mt-3 space-y-2 text-sm text-slate-600">{children}</ul>
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600">
            An IoT-based smart healthcare and hospital coordination platform connecting rural clinics, ambulances and hospitals.
          </p>
        </div>
        <FooterCol title="Explore">
          {NAV_LINKS.slice(1).map(([label, href]) => (
            <li key={href}>
              <a href={href} className="hover:text-teal-700">
                {label}
              </a>
            </li>
          ))}
        </FooterCol>
        <FooterCol title="Built with">
          <li className="flex items-center gap-2">
            <Wifi className="h-3.5 w-3.5" /> ESP32 · MAX30102 · AD8232 · DS18B20
          </li>
          <li>React · TypeScript · Node.js · WebSockets</li>
        </FooterCol>
      </div>
      <div className="border-t border-slate-100 py-5 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} RuralCare. Hackathon prototype (HC02 · HC18 · HC21).
      </div>
    </footer>
  );
}

export default function LandingPage() {
  const { user } = useAuth();
  const dashboardTo = user ? ROLE_HOME[user.role] : '/login';
  return (
    <div className="min-h-screen bg-slate-50">
      <a href="#features" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Navbar dashboardTo={dashboardTo} />
      <main>
        <Hero dashboardTo={dashboardTo} />
        <Problems />
        <Solutions />
        <HowItWorks />
        <Technology />
        <Impact />
        <FinalCta dashboardTo={dashboardTo} />
      </main>
      <Footer />
    </div>
  );
}

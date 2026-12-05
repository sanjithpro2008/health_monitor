import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Send } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ArrivalBadge, TransferStatusBadge, VitalsStrip } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { formatDateTime } from '@/lib/format';
import {
  createTransfer,
  getLookups,
  listAmbulanceTransfers,
  listPatientEcg,
  listPatientReadings,
  listPatients,
} from '@/services/api';
import type { AmbulanceTransfer, Lookups, Patient, StoredEcgBatch, VitalReading } from '@/types';

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 focus:border-teal-500 focus:outline-none';

export default function TransferPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [lookups, setLookups] = useState<Lookups>({ hospitals: [], ambulances: [], clinics: [] });
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState('');
  const [hospital, setHospital] = useState('');
  const [ambulance, setAmbulance] = useState('');
  const [eta, setEta] = useState('');
  const [notes, setNotes] = useState('');
  const [additional, setAdditional] = useState('');
  const [latest, setLatest] = useState<VitalReading | null>(null);
  const [ecg, setEcg] = useState<StoredEcgBatch | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<AmbulanceTransfer | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const loadTransfers = useCallback(async () => {
    try {
      setTransfers(await listAmbulanceTransfers());
    } catch {
      /* the list is secondary; the form still works */
    }
  }, []);

  useEffect(() => {
    Promise.all([listPatients(), getLookups(), listAmbulanceTransfers()])
      .then(([p, l, t]) => {
        setPatients(p);
        setLookups(l);
        setTransfers(t);
        if (l.hospitals.length === 1) setHospital(l.hospitals[0]);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load transfer form'))
      .finally(() => setLoading(false));
  }, []);
  useRealtimeReload(['transfer_status_update', 'ambulance_patient'], loadTransfers);

  // Load the readings that will accompany the transfer when a patient is selected.
  useEffect(() => {
    setLatest(null);
    setEcg(null);
    const p = patients.find((x) => x.id === patientId);
    setNotes(p?.medical_notes ?? '');
    if (!patientId) return;
    let cancelled = false;
    Promise.all([listPatientReadings(patientId).catch(() => []), listPatientEcg(patientId, 1).catch(() => [])]).then(
      ([h, e]) => {
        if (cancelled) return;
        const sorted = [...h].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setLatest(sorted[0] ?? null);
        setEcg(e[0] ?? null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [patientId, patients]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSent(null);
    if (!patientId) return setFormError('Select a patient to transfer.');
    if (!hospital) return setFormError('Select the receiving hospital.');
    const etaNum = eta.trim() === '' ? null : Number(eta);
    if (etaNum != null && (Number.isNaN(etaNum) || etaNum < 0 || etaNum > 1440)) {
      return setFormError('Estimated arrival time must be a number of minutes (0–1440).');
    }
    setSending(true);
    try {
      const created = await createTransfer({
        patient_id: patientId,
        receiving_hospital: hospital,
        ambulance_id: ambulance || null,
        eta_minutes: etaNum,
        emergency_notes: notes.trim() || null,
        additional_info: additional.trim() || null,
      });
      setSent(created);
      setPatientId('');
      setHospital(lookups.hospitals.length === 1 ? lookups.hospitals[0] : '');
      setAmbulance('');
      setEta('');
      setAdditional('');
      await loadTransfers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not send the patient.');
    } finally {
      setSending(false);
    }
  };

  const mine = useMemo(
    () => [...transfers].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [transfers],
  );

  if (loading) return <Spinner label="Loading transfer form" />;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        {error && <ErrorState message={error} />}
        <Card>
          <CardHeader title="Transfer a patient to hospital" subtitle="The hospital sees this immediately, before the ambulance arrives" />
          <form onSubmit={submit} className="space-y-5 px-5 py-5" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="t-patient" className="mb-1 block text-xs font-medium text-navy-900">
                  Patient <span className="text-rose-500">*</span>
                </label>
                <select id="t-patient" value={patientId} onChange={(e) => setPatientId(e.target.value)} className={input}>
                  <option value="">Select a patient</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.patient_code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-hospital" className="mb-1 block text-xs font-medium text-navy-900">
                  Receiving hospital <span className="text-rose-500">*</span>
                </label>
                <select id="t-hospital" value={hospital} onChange={(e) => setHospital(e.target.value)} className={input}>
                  <option value="">Select hospital</option>
                  {lookups.hospitals.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-ambulance" className="mb-1 block text-xs font-medium text-navy-900">
                  Ambulance ID (if assigned)
                </label>
                <select id="t-ambulance" value={ambulance} onChange={(e) => setAmbulance(e.target.value)} className={input}>
                  <option value="">Not assigned yet</option>
                  {lookups.ambulances.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-eta" className="mb-1 block text-xs font-medium text-navy-900">
                  Estimated arrival time (minutes)
                </label>
                <input id="t-eta" type="number" min={0} max={1440} value={eta} onChange={(e) => setEta(e.target.value)} placeholder="e.g. 25" className={input} />
              </div>
            </div>

            <div>
              <p className="mb-1 text-xs font-medium text-navy-900">Available sensor readings sent with the transfer</p>
              {!patientId ? (
                <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-500">Select a patient to see the readings that will be shared.</p>
              ) : (
                <>
                  <VitalsStrip
                    heartRate={latest?.heart_rate ?? null}
                    spo2={latest?.spo2 ?? null}
                    temperature={latest?.temperature ?? null}
                    ecgAvailable={!!ecg && ecg.samples.length > 0}
                  />
                  {latest && (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Latest saved measurement: {formatDateTime(latest.created_at)}
                      {latest.source === 'demonstration' && (
                        <Badge tone="amber" className="ml-2">
                          DEMO DATA
                        </Badge>
                      )}
                    </p>
                  )}
                  {latest?.source === 'demonstration' && (
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-800">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      The latest measurement is demonstration data, not a real device reading. Take a real measurement before transfer if possible.
                    </p>
                  )}
                </>
              )}
            </div>

            <div>
              <label htmlFor="t-notes" className="mb-1 block text-xs font-medium text-navy-900">
                Medical notes
              </label>
              <textarea id="t-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason for transfer, symptoms, allergies, medication…" className={input} />
            </div>
            <div>
              <label htmlFor="t-additional" className="mb-1 block text-xs font-medium text-navy-900">
                Additional information
              </label>
              <textarea id="t-additional" rows={2} value={additional} onChange={(e) => setAdditional(e.target.value)} placeholder="Anything else the hospital should know…" className={input} />
            </div>

            {formError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
            {sent && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>{sent.patient_name}</strong> was sent to {sent.receiving_hospital ?? 'the hospital'}. Transfer ID:{' '}
                  <strong className="tabular-nums">{sent.transfer_id ?? sent.id}</strong>. The hospital has been notified.
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={sending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-6 py-3 text-base font-semibold text-white shadow-card hover:bg-teal-700 disabled:opacity-50 sm:w-auto"
            >
              <Send className="h-5 w-5" /> {sending ? 'Sending…' : 'Send Patient to Hospital'}
            </button>
          </form>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader title="Transfer status" subtitle="Updates live from ambulance and hospital" />
        {mine.length === 0 ? (
          <EmptyState title="No transfers yet" description="Transfers you send appear here with their current status." />
        ) : (
          <ul className="max-h-[640px] divide-y divide-slate-100 overflow-auto">
            {mine.map((t) => (
              <li key={t.id} className="space-y-1.5 px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-navy-950">{t.patient_name}</p>
                  <span className="text-[11px] tabular-nums text-slate-500">{t.transfer_id ?? '—'}</span>
                </div>
                <p className="text-xs text-slate-500">
                  → {t.receiving_hospital ?? '—'} · {t.ambulance_id ?? 'no ambulance'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <TransferStatusBadge status={t.transfer_status} />
                  <ArrivalBadge status={t.arrival_status} />
                </div>
                {t.patient_id && (
                  <Link to={`/clinic/patients/${t.patient_id}`} className="text-[11px] font-medium text-teal-700 hover:text-teal-800">
                    View patient →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

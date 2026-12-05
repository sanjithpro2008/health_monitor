import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Card, CardHeader, EmptyState, ErrorState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { getLookups, listPatients } from '@/services/api';
import * as care from '@/services/careApi';
import type { Patient, Referral } from '@/types';

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 focus:border-teal-500 focus:outline-none';
const button = 'rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50';

/** Clinic: create referrals and show the QR. Hospital: verify a code, issue a token, assign a doctor. Doctor: view and verify. */
export default function ReferralsPage() {
  const role = useAuth().user?.role;
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [hospitals, setHospitals] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; full_name: string }>>([]);
  const [form, setForm] = useState({ patient_id: '', to_hospital: '', reason: '', urgency: 'routine' as Referral['urgency'] });
  const [code, setCode] = useState('');
  const [found, setFound] = useState<{ referral: Referral; patient: Patient } | null>(null);
  const [qr, setQr] = useState<{ referral_code: string; qr_data_url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'Request failed');
  const load = useCallback(() => {
    care.listReferrals().then(setReferrals).catch(fail);
  }, []);
  useEffect(load, [load]);
  useRealtimeReload(['referral_created', 'referral_updated'], load, 30000);
  useEffect(() => {
    if (role === 'clinic') {
      listPatients().then(setPatients).catch(fail);
      getLookups().then((l) => setHospitals(l.hospitals)).catch(fail);
    }
    if (role === 'hospital') care.listDoctors().then(setDoctors).catch(fail);
  }, [role]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const referral = await care.createReferral(form);
      setNotice(`Referral ${referral.referral_code} created.`);
      setQr(await care.getReferralQr(referral.id));
    });
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    setFound(null);
    void run(async () => setFound(await care.verifyReferralCode(code.trim())));
  };

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} />}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</div>}

      {role === 'clinic' && (
        <Card>
          <CardHeader title="New referral" />
          <form onSubmit={create} className="grid gap-3 px-5 py-4 sm:grid-cols-2">
            <select required aria-label="Patient" className={field} value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })}>
              <option value="">Select patient</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.patient_code})
                </option>
              ))}
            </select>
            <select required aria-label="Hospital" className={field} value={form.to_hospital} onChange={(e) => setForm({ ...form, to_hospital: e.target.value })}>
              <option value="">Select hospital</option>
              {hospitals.map((h) => (
                <option key={h}>{h}</option>
              ))}
            </select>
            <select aria-label="Urgency" className={field} value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value as Referral['urgency'] })}>
              <option value="routine">Routine</option>
              <option value="urgent">Urgent</option>
              <option value="emergency">Emergency</option>
            </select>
            <input required aria-label="Reason" placeholder="Reason, symptoms and observations" className={field} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            <button className={button} disabled={busy}>
              {busy ? 'Saving…' : 'Create referral'}
            </button>
          </form>
        </Card>
      )}

      {(role === 'hospital' || role === 'doctor') && (
        <Card>
          <CardHeader title="Verify referral" subtitle="Scan with a QR scanner that types text, or enter the code" />
          <form onSubmit={verify} className="flex gap-2 px-5 py-4">
            <input required aria-label="Referral code" placeholder="RF-0001-XXXX" className={field} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className={button} disabled={busy}>
              Verify
            </button>
          </form>
          {found && (
            <div className="space-y-2 border-t border-slate-100 px-5 py-4 text-sm text-navy-950">
              <p className="font-semibold">
                {found.patient.name} ({found.patient.patient_code}) · {found.patient.age ?? '—'} yrs · {found.patient.gender ?? '—'}
              </p>
              <p>{found.referral.reason}</p>
              <p className="text-xs text-slate-600">Medical notes: {found.patient.medical_notes ?? 'none'}</p>
              {role === 'hospital' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const { token } = await care.issueReferralToken(found.referral.id);
                        setNotice(`Queue token ${token.token_number} issued.`);
                      })
                    }
                  >
                    Issue queue token
                  </button>
                  <select
                    aria-label="Assign doctor"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value=""
                    onChange={(e) => {
                      const doctorId = e.target.value;
                      void run(async () => {
                        await care.assignDoctor(found.patient.id, doctorId);
                        setNotice('Doctor assigned.');
                      });
                    }}
                  >
                    <option value="">Assign doctor…</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {qr && (
        <Card className="p-5 text-center">
          <img src={qr.qr_data_url} alt={`QR code for ${qr.referral_code}`} className="mx-auto h-48 w-48" />
          <p className="mt-2 text-sm font-medium text-navy-950">{qr.referral_code}</p>
        </Card>
      )}

      <Card>
        <CardHeader title="Referrals" />
        {referrals.length === 0 ? (
          <EmptyState title="No referrals yet" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {referrals.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-navy-950">{r.referral_code}</p>
                  <p className="text-xs text-slate-600">
                    {r.from_clinic ?? '—'} → {r.to_hospital} · {r.reason}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={r.urgency === 'routine' ? 'slate' : r.urgency === 'urgent' ? 'amber' : 'red'}>{r.urgency}</Badge>
                  <Badge tone="teal">{r.status}</Badge>
                  <button className="text-xs font-medium text-teal-700 underline" onClick={() => void run(async () => setQr(await care.getReferralQr(r.id)))}>
                    Show QR
                  </button>
                  {(role === 'hospital' || role === 'doctor') && r.status !== 'completed' && r.status !== 'cancelled' && (
                    <button className="text-xs font-medium text-navy-900 underline" onClick={() => void run(async () => void (await care.updateReferralStatus(r.id, 'completed')))}>
                      Mark completed
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

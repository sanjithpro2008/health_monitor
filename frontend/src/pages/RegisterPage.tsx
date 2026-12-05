import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Card, CardHeader, ErrorState } from '@/components/ui';
import { listPatients, nextPatientCode, registerPatient } from '@/services/api';
import type { Gender } from '@/types';

interface FormState {
  name: string;
  age: string;
  gender: string;
  contact_number: string;
  address: string;
  emergency_contact: string;
  medical_notes: string;
  assigned_clinic: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  age: '',
  gender: '',
  contact_number: '',
  address: '',
  emergency_contact: '',
  medical_notes: '',
  assigned_clinic: '',
};

export default function RegisterPage() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [code, setCode] = useState('…');
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recent, setRecent] = useState<{ id: string; name: string; patient_code: string }[]>([]);

  const refresh = () => {
    nextPatientCode()
      .then(setCode)
      .catch(() => setCode('RC-????'));
    listPatients()
      .then((rows) => setRecent(rows.slice(0, 6).map((r) => ({ id: r.id, name: r.name, patient_code: r.patient_code }))))
      .catch(() => undefined);
  };

  useEffect(refresh, []);

  const set = (key: keyof FormState, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = (): boolean => {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (form.name.trim().length < 2) next.name = 'Patient name is required.';
    const age = Number(form.age);
    if (!form.age || Number.isNaN(age) || age < 0 || age > 130) next.age = 'Enter a valid age (0–130).';
    if (!['Male', 'Female', 'Other'].includes(form.gender)) next.gender = 'Select a gender.';
    const phone = form.contact_number.replace(/[\s-()]/g, '');
    if (!/^\+?\d{7,15}$/.test(phone)) next.contact_number = 'Enter a valid contact number (7–15 digits).';
    if (form.emergency_contact && !/^\+?[\d\s-()]{7,20}$/.test(form.emergency_contact))
      next.emergency_contact = 'Enter a valid emergency contact.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccess(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const created = await registerPatient({
        name: form.name.trim(),
        age: Number(form.age),
        gender: form.gender as Gender,
        contact_number: form.contact_number.trim(),
        address: form.address.trim() || null,
        emergency_contact: form.emergency_contact.trim() || null,
        medical_notes: form.medical_notes.trim() || null,
        assigned_clinic: form.assigned_clinic.trim() || null,
      });
      setSuccess(`Patient ${created.name} registered with ID ${created.patient_code}.`);
      setForm(EMPTY_FORM);
      refresh();
    } catch (err) {
      setErrors({ name: err instanceof Error ? err.message : 'Registration failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const field = (
    key: keyof FormState,
    label: string,
    placeholder: string,
    type = 'text',
    required = false,
  ) => (
    <div>
      <label htmlFor={`f-${key}`} className="mb-1 block text-xs font-medium text-navy-900">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      <input
        id={`f-${key}`}
        type={type}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        placeholder={placeholder}
        className={`w-full rounded-lg border px-3 py-2 text-sm text-navy-950 focus:outline-none ${
          errors[key] ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300 focus:border-teal-500'
        }`}
      />
      {errors[key] && <p className="mt-1 text-xs text-rose-600">{errors[key]}</p>}
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Register a new patient" subtitle="Patient ID is generated automatically" />
        <form onSubmit={submit} className="space-y-4 px-5 py-5" noValidate>
          <div className="rounded-lg bg-navy-50 px-4 py-3 text-sm">
            <span className="font-medium text-navy-900">Patient ID: </span>
            <span className="font-semibold tabular-nums text-teal-700">{code}</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field('name', 'Patient name', 'Full name', 'text', true)}
            {field('age', 'Age', 'Years', 'number', true)}
            <div>
              <label htmlFor="f-gender" className="mb-1 block text-xs font-medium text-navy-900">
                Gender <span className="text-rose-500">*</span>
              </label>
              <select
                id="f-gender"
                value={form.gender}
                onChange={(e) => set('gender', e.target.value)}
                className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-navy-950 focus:outline-none ${
                  errors.gender ? 'border-rose-400' : 'border-slate-300 focus:border-teal-500'
                }`}
              >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
              {errors.gender && <p className="mt-1 text-xs text-rose-600">{errors.gender}</p>}
            </div>
            {field('contact_number', 'Contact number', 'e.g. 9876543210', 'tel', true)}
            {field('emergency_contact', 'Emergency contact', 'Name and number', 'text')}
            {field('assigned_clinic', 'Assigned clinic', 'e.g. Primary Health Centre, Rampur')}
          </div>
          {field('address', 'Address', 'Village, district, state')}
          <div>
            <label htmlFor="f-medical_notes" className="mb-1 block text-xs font-medium text-navy-900">
              Medical notes
            </label>
            <textarea
              id="f-medical_notes"
              value={form.medical_notes}
              onChange={(e) => set('medical_notes', e.target.value)}
              rows={3}
              placeholder="Allergies, chronic conditions, current medication…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-950 focus:border-teal-500 focus:outline-none"
            />
          </div>
          {success && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{success}</div>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" /> {submitting ? 'Registering…' : 'Register patient'}
          </button>
        </form>
      </Card>

      <Card>
        <CardHeader title="Recently registered" />
        {loadError && <ErrorState message={loadError} onRetry={refresh} />}
        {recent.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">No patients registered yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-5 py-3">
                <span className="text-sm font-medium text-navy-950">{p.name}</span>
                <span className="text-xs tabular-nums text-slate-500">{p.patient_code}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

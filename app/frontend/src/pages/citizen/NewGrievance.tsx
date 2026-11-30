import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { createComplaintSchema, type CategoryDto } from '@grievance/shared';
import { catalog, complaints } from '../../api/endpoints';
import { Field, FormError } from '../../components/Field';
import { apiErrorState, zodFieldErrors, type FieldErrors } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';
import { currentLang } from '../../i18n';

const MAX_FILE = 5 * 1024 * 1024;
const ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

export default function NewGrievance() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [form, setForm] = useState({ categoryCode: '', title: '', description: '', location: '' });
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failedAttempt, setFailedAttempt] = useState(0);
  const lang = currentLang();

  // After a failed submit, move focus to the first invalid field once it has rendered (WCAG 3.3.1).
  useEffect(() => {
    if (failedAttempt) document.getElementById('grievance-form')?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [failedAttempt]);

  useEffect(() => {
    catalog.categories().then((r) => setCategories(r.items), (err: unknown) => setError(apiErrorState(err, t)));
  }, [t]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = createComplaintSchema.safeParse(form);
    const errs = parsed.success ? {} : zodFieldErrors(parsed.error, t);
    if (file && file.size > MAX_FILE) errs.attachment = t('validation.fileTooLarge', { mb: 5 });
    setFields(errs);
    if (Object.keys(errs).length > 0) {
      setFailedAttempt((n) => n + 1);
      return;
    }
    const data = new FormData();
    for (const [k, v] of Object.entries(form)) data.append(k, v);
    if (file) data.append('attachment', file, file.name);
    setBusy(true);
    try {
      const res = await complaints.create(data);
      announce(t('newGrievance.created', { ref: res.referenceId }));
      void navigate(`/citizen/g/${res.referenceId}`);
    } catch (err) {
      const s = apiErrorState(err, t);
      setFields(s.fields);
      setError(s);
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <>
      <PageTitle>{t('newGrievance.title')}</PageTitle>
      <form id="grievance-form" className="form" noValidate onSubmit={(e) => void submit(e)}>
        <FormError message={error?.form} requestId={error?.requestId} />
        <Field label={t('fields.category')} error={fields.categoryCode} required>
          {(p) => (
            <select {...p} value={form.categoryCode} onChange={set('categoryCode')}>
              <option value="">{t('newGrievance.chooseCategory')}</option>
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name[lang]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('fields.title')} hint={t('newGrievance.titleHint')} error={fields.title} required>
          {(p) => <input {...p} maxLength={120} value={form.title} onChange={set('title')} />}
        </Field>
        <Field label={t('fields.description')} hint={t('newGrievance.descriptionHint')} error={fields.description} required>
          {(p) => <textarea {...p} rows={6} maxLength={4000} value={form.description} onChange={set('description')} />}
        </Field>
        <Field label={t('fields.location')} hint={t('newGrievance.locationHint')} error={fields.location} required>
          {(p) => <input {...p} maxLength={120} value={form.location} onChange={set('location')} />}
        </Field>
        <Field label={t('fields.attachment')} hint={t('newGrievance.attachmentHint', { mb: 5 })} error={fields.attachment}>
          {(p) => <input {...p} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
        </Field>
        <button className="button" type="submit" disabled={busy}>
          {busy ? t('common.working') : t('newGrievance.submit')}
        </button>
      </form>
    </>
  );
}

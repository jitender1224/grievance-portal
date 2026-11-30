import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { CONSENT_VERSION, registerSchema } from '@grievance/shared';
import { auth } from '../../api/endpoints';
import { Field, FormError } from '../../components/Field';
import { apiErrorState, zodFieldErrors, type FieldErrors } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';
import { currentLang, LANGS, LANGUAGE_NAMES } from '../../i18n';

/**
 * Citizen sign-up with DPDP Act 2023 consent (P1): the checkbox is unticked by default, required, and shows the purpose and
 * version. Only name, mobile and password are collected (P2); there is no Aadhaar field or prompt (P3).
 */
export default function Register() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [form, setForm] = useState({ name: '', mobile: '', password: '', preferredLanguage: currentLang() as 'en' | 'hi' });
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState('');
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failedAttempt, setFailedAttempt] = useState(0);

  useEffect(() => {
    if (failedAttempt) document.getElementById('register-form')?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [failedAttempt]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const body = { ...form, consent: { accepted: consent as true, version: CONSENT_VERSION } };
    const parsed = registerSchema.safeParse(body);
    const errs = parsed.success ? {} : zodFieldErrors(parsed.error, t);
    if (!consent) errs.consent = t('register.consentRequired');
    setFields(errs);
    if (!parsed.success || !consent) {
      setFailedAttempt((n) => n + 1);
      return;
    }
    setBusy(true);
    try {
      await auth.register({ ...form, consent: { accepted: true, version: CONSENT_VERSION } });
      setStep('otp');
      announce(t('register.otpSent'));
    } catch (err) {
      const s = apiErrorState(err, t);
      setFields(s.fields);
      setError(s);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await auth.verifyOtp(form.mobile, code);
      announce(t('register.verified'));
      void navigate('/login');
    } catch (err) {
      setError(apiErrorState(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'otp') {
    return (
      <>
        <PageTitle>{t('register.otpTitle')}</PageTitle>
        <p>{t('register.otpText')}</p>
        <form onSubmit={(e) => void verify(e)} noValidate className="form">
          <FormError message={error?.form} requestId={error?.requestId} />
          <Field label={t('fields.otp')} hint={t('fields.otpHint')} required>
            {(p) => <input {...p} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <button className="button" type="submit" disabled={busy}>
            {t('register.verify')}
          </button>
        </form>
      </>
    );
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <>
      <PageTitle>{t('register.title')}</PageTitle>
      <p>{t('register.intro')}</p>
      <form id="register-form" onSubmit={(e) => void submit(e)} noValidate className="form">
        <FormError message={error?.form} requestId={error?.requestId} />
        <Field label={t('fields.name')} error={fields.name} required>
          {(p) => <input {...p} autoComplete="name" value={form.name} onChange={set('name')} />}
        </Field>
        <Field label={t('fields.mobile')} hint={t('fields.mobileHint')} error={fields.mobile} required>
          {(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="tel" value={form.mobile} onChange={set('mobile')} />}
        </Field>
        <Field label={t('fields.newPassword')} hint={t('fields.passwordHint', { min: 12 })} error={fields.password} required>
          {(p) => <input {...p} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}
        </Field>
        <Field label={t('fields.language')}>
          {(p) => (
            <select {...p} value={form.preferredLanguage} onChange={set('preferredLanguage')}>
              {LANGS.map((l) => (
                <option key={l} value={l} lang={l}>
                  {LANGUAGE_NAMES[l]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <fieldset className={`consent${fields.consent ? ' field--error' : ''}`} aria-describedby="consent-purpose consent-error">
          <legend>{t('register.consentLegend')}</legend>
          <p id="consent-purpose" className="hint">
            {t('register.consentPurpose')} <Link to="/privacy">{t('footer.privacy')}</Link>
          </p>
          {fields.consent ? (
            <p id="consent-error" className="error-text">
              {fields.consent}
            </p>
          ) : null}
          <div className="checkbox">
            <input
              id="consent"
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              aria-invalid={fields.consent ? true : undefined}
              aria-describedby={fields.consent ? 'consent-purpose consent-error' : 'consent-purpose'}
              required
            />
            <label htmlFor="consent">{t('register.consentLabel', { version: CONSENT_VERSION })}</label>
          </div>
        </fieldset>
        <button className="button" type="submit" disabled={busy}>
          {busy ? t('common.working') : t('register.submit')}
        </button>
      </form>
    </>
  );
}

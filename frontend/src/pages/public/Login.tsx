import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { HOME_FOR, useSession } from '../../auth/session';
import { Field, FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { PageTitle } from '../../components/PageTitle';

/** Same-site path only: rejects //host and /\\host (browsers treat the backslash as a slash) and absolute URLs. */
const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : null);

export default function Login() {
  const { t } = useTranslation();
  const { login } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await login(mobile, password);
      const next = params.get('next');
      void navigate(user.mustChangePassword ? '/change-password' : (safeNext(next) ?? HOME_FOR[user.role]));
    } catch (err) {
      setError(apiErrorState(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle>{t('login.title')}</PageTitle>
      <form onSubmit={(e) => void submit(e)} noValidate className="form">
        <FormError message={error?.form} requestId={error?.requestId} />
        <Field label={t('fields.mobile')} hint={t('fields.mobileHint')} required>
          {(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />}
        </Field>
        <Field label={t('fields.password')} required>
          {(p) => <input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <button className="button" type="submit" disabled={busy}>
          {busy ? t('common.working') : t('login.submit')}
        </button>
      </form>
      <p>
        <Link to="/forgot-password">{t('login.forgot')}</Link>
      </p>
      <p>
        {t('login.noAccount')} <Link to="/register">{t('nav.register')}</Link>
      </p>
    </>
  );
}

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { auth } from '../../api/endpoints';
import { Field, FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';

export default function ForgotPassword() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const [sent, setSent] = useState(false);
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);

  async function run(e: FormEvent, fn: () => Promise<void>) {
    e.preventDefault();
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  return (
    <>
      <PageTitle>{t('forgot.title')}</PageTitle>
      {!sent ? (
        <form className="form" noValidate onSubmit={(e) => void run(e, async () => { await auth.forgot(mobile); setSent(true); announce(t('forgot.sent')); })}>
          <FormError message={error?.form} requestId={error?.requestId} />
          <Field label={t('fields.mobile')} hint={t('fields.mobileHint')} required>
            {(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />}
          </Field>
          <button className="button" type="submit">{t('forgot.send')}</button>
        </form>
      ) : (
        <form className="form" noValidate onSubmit={(e) => void run(e, async () => { await auth.reset(mobile, code, password); announce(t('forgot.done')); void navigate('/login'); })}>
          <p>{t('forgot.sent')}</p>
          <FormError message={error?.form} requestId={error?.requestId} />
          <Field label={t('fields.otp')} hint={t('fields.otpHint')} required>
            {(p) => <input {...p} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <Field label={t('fields.newPassword')} hint={t('fields.passwordHint', { min: 12 })} required>
            {(p) => <input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <button className="button" type="submit">{t('forgot.reset')}</button>
        </form>
      )}
    </>
  );
}

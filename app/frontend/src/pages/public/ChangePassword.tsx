import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';
import { PASSWORD_MIN_LENGTH } from '@grievance/shared';
import { renewCsrf } from '../../api/client';
import { auth } from '../../api/endpoints';
import { HOME_FOR, useSession } from '../../auth/session';
import { Field, FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';

export default function ChangePassword() {
  const { t } = useTranslation();
  const { user, loading, reload } = useSession();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  if (loading) return <p role="status">{t('common.loading')}</p>;
  if (!user) return <Navigate to="/login" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await auth.changePassword(current, next);
      await renewCsrf();
      await reload();
      announce(t('changePassword.done'));
      void navigate(HOME_FOR[user!.role]);
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  return (
    <>
      <PageTitle>{t('changePassword.title')}</PageTitle>
      {user.mustChangePassword ? <p className="notice">{t('changePassword.required')}</p> : null}
      <form className="form" noValidate onSubmit={(e) => void submit(e)}>
        <FormError message={error?.form} requestId={error?.requestId} />
        <Field label={t('fields.currentPassword')} required>
          {(p) => <input {...p} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
        <Field label={t('fields.newPassword')} hint={t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH[user.role] })} required>
          {(p) => <input {...p} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <button className="button" type="submit">{t('changePassword.submit')}</button>
      </form>
    </>
  );
}

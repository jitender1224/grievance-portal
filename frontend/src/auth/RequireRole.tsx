import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import type { Role } from '@grievance/shared';
import { PageTitle } from '../components/PageTitle';
import { useSession } from './session';

/** Route guard - UX only; the API enforces every role and scope check (C1-C3). */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useSession();
  const { t } = useTranslation();
  const location = useLocation();
  if (loading) return <p role="status">{t('common.loading')}</p>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (!roles.includes(user.role)) {
    return (
      <>
        <PageTitle>{t('errors.forbiddenTitle')}</PageTitle>
        <p>{t('errors.forbiddenText')}</p>
      </>
    );
  }
  return <>{children}</>;
}

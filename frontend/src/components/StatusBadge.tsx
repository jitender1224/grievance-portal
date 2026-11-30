import { useTranslation } from 'react-i18next';

/** Status as text, never colour alone (WCAG 1.4.1). */
export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return <span className={`badge badge--${status.toLowerCase()}`}>{t(`status.${status}`)}</span>;
}

export function OverdueBadge() {
  const { t } = useTranslation();
  return <span className="badge badge--overdue">{t('complaint.overdue')}</span>;
}

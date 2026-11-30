import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COMPLAINT_STATUSES } from '@grievance/shared';
import { ComplaintTable } from '../../components/ComplaintTable';
import { PageTitle } from '../../components/PageTitle';

/** Department queue (C2: the API scopes it to the officer's department). Filters are plain form controls. */
export default function Queue() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  const [overdue, setOverdue] = useState(false);
  return (
    <>
      <PageTitle>{t('officer.title')}</PageTitle>
      <form className="filters" onSubmit={(e) => e.preventDefault()} aria-label={t('common.filters')}>
        <div className="field">
          <label htmlFor="status-filter">{t('complaint.status')}</label>
          <select id="status-filter" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('common.all')}</option>
            {COMPLAINT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="checkbox">
          <input id="overdue-filter" type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
          <label htmlFor="overdue-filter">{t('officer.onlyOverdue')}</label>
        </div>
      </form>
      <ComplaintTable
        caption={t('officer.caption')}
        filters={{ status: status ? [status] : undefined, overdue: overdue || undefined }}
        basePath="/officer"
      />
    </>
  );
}

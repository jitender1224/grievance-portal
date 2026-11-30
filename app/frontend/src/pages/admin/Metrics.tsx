import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { admin, type DepartmentMetrics } from '../../api/endpoints';
import { DataTable } from '../../components/DataTable';
import { FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { PageTitle } from '../../components/PageTitle';
import { currentLang, formatDate } from '../../i18n';

/** Aggregate turnaround metrics as accessible tables (ADR-0006; no charts in this slice). */
export default function Metrics() {
  const { t } = useTranslation();
  const [data, setData] = useState<{ from: string; to: string; departments: DepartmentMetrics[] } | null>(null);
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const lang = currentLang();
  useEffect(() => {
    admin.metrics().then(setData, (err: unknown) => setError(apiErrorState(err, t)));
  }, [t]);

  const name = (d: DepartmentMetrics) => (d.name ? d.name[lang] : t('metrics.unrouted'));
  const hours = (s: { n: number; median: number | null; p90: number | null }) =>
    s.n === 0 ? t('metrics.noData') : t('metrics.hours', { median: s.median, p90: s.p90, n: s.n });

  return (
    <>
      <PageTitle>{t('metrics.title')}</PageTitle>
      <FormError message={error?.form} requestId={error?.requestId} />
      {data ? (
        <>
          <p>{t('metrics.window', { from: formatDate(data.from), to: formatDate(data.to) })}</p>
          <DataTable
            caption={t('metrics.countsCaption')}
            rows={data.departments}
            rowKey={(d) => d.code}
            empty={t('metrics.noData')}
            columns={[
              { key: 'dept', header: t('fields.department'), rowHeader: true, cell: name },
              { key: 'total', header: t('metrics.total'), cell: (d) => d.counts.total },
              { key: 'open', header: t('metrics.open'), cell: (d) => d.counts.open },
              { key: 'overdue', header: t('metrics.overdue'), cell: (d) => d.counts.overdue },
              { key: 'reopen', header: t('metrics.reopenRate'), cell: (d) => (d.reopenRate === null ? t('metrics.noData') : `${Math.round(d.reopenRate * 100)}%`) },
            ]}
          />
          <DataTable
            caption={t('metrics.timesCaption')}
            rows={data.departments}
            rowKey={(d) => d.code}
            empty={t('metrics.noData')}
            columns={[
              { key: 'dept', header: t('fields.department'), rowHeader: true, cell: name },
              { key: 'pickup', header: t('metrics.pickup'), cell: (d) => hours(d.pickupHours) },
              { key: 'work', header: t('metrics.work'), cell: (d) => hours(d.workHours) },
              { key: 'e2e', header: t('metrics.endToEnd'), cell: (d) => hours(d.endToEndHours) },
            ]}
          />
        </>
      ) : !error ? (
        <p role="status">{t('common.loading')}</p>
      ) : null}
    </>
  );
}

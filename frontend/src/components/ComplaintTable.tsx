import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { complaints, type ComplaintListItemDto, type ListFilters } from '../api/endpoints';
import { formatDate } from '../i18n';
import { DataTable } from './DataTable';
import { FormError } from './Field';
import { apiErrorState } from './forms';
import { OverdueBadge, StatusBadge } from './StatusBadge';

/** Paged complaint list (cursor + "Load more"), shared by citizen, officer and admin views. */
export function ComplaintTable({ caption, filters, basePath }: { caption: string; filters: ListFilters; basePath: string }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ComplaintListItemDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const key = JSON.stringify(filters);
  const loading = loadedKey !== key || moreLoading;

  // First page whenever the filters change; state is only set from the promise callbacks.
  useEffect(() => {
    let live = true;
    complaints.list(JSON.parse(key) as ListFilters).then(
      (page) => {
        if (!live) return;
        setRows(page.items);
        setCursor(page.nextCursor);
        setError(null);
        setLoadedKey(key);
      },
      (err: unknown) => {
        if (!live) return;
        setError(apiErrorState(err, t));
        setLoadedKey(key);
      },
    );
    return () => {
      live = false;
    };
  }, [key, t]);

  const loadMore = useCallback(
    async (after: string) => {
      setMoreLoading(true);
      try {
        const page = await complaints.list({ ...(JSON.parse(key) as ListFilters), cursor: after });
        setRows((prev) => [...prev, ...page.items]);
        setCursor(page.nextCursor);
      } catch (err) {
        setError(apiErrorState(err, t));
      } finally {
        setMoreLoading(false);
      }
    },
    [key, t],
  );

  return (
    <div aria-busy={loading}>
      <FormError message={error?.form} requestId={error?.requestId} />
      {loading && rows.length === 0 ? <p role="status">{t('common.loading')}</p> : null}
      {!loading || rows.length > 0 ? (
        <DataTable
          caption={caption}
          rows={rows}
          rowKey={(r) => r.referenceId}
          empty={t('complaint.none')}
          columns={[
            { key: 'ref', header: t('complaint.reference'), rowHeader: true, cell: (r) => <Link to={`${basePath}/g/${r.referenceId}`}>{r.referenceId}</Link> },
            { key: 'title', header: t('fields.title'), cell: (r) => r.title },
            {
              key: 'status',
              header: t('complaint.status'),
              cell: (r) => (
                <>
                  <StatusBadge status={r.status} /> {r.isOverdue ? <OverdueBadge /> : null}
                </>
              ),
            },
            { key: 'created', header: t('complaint.filedOn'), cell: (r) => <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time> },
          ]}
        />
      ) : null}
      {cursor ? (
        <button type="button" className="button button--secondary" disabled={loading} onClick={() => void loadMore(cursor)}>
          {t('common.loadMore')}
        </button>
      ) : null}
    </div>
  );
}

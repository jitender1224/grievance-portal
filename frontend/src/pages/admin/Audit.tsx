import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { admin, type AuditItem } from '../../api/endpoints';
import { DataTable } from '../../components/DataTable';
import { FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { PageTitle } from '../../components/PageTitle';
import { formatDate } from '../../i18n';

/** Audit trail (plan 03 H12): ids and codes only, no note text. */
export default function Audit() {
  const { t } = useTranslation();
  const [source, setSource] = useState<'complaint' | 'admin'>('complaint');
  const [referenceId, setReferenceId] = useState('');
  const [applied, setApplied] = useState('');
  const [rows, setRows] = useState<AuditItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);

  const filter = useCallback(
    (after?: string) => admin.audit({ source, referenceId: source === 'complaint' && applied ? applied : undefined, cursor: after }),
    [source, applied],
  );
  useEffect(() => {
    let live = true;
    filter().then(
      (page) => {
        if (!live) return;
        setRows(page.items);
        setCursor(page.nextCursor);
        setError(null);
      },
      (err: unknown) => live && setError(apiErrorState(err, t)),
    );
    return () => {
      live = false;
    };
  }, [filter, t]);
  async function loadMore(after: string) {
    try {
      const page = await filter(after);
      setRows((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  return (
    <>
      <PageTitle>{t('audit.title')}</PageTitle>
      <form className="filters" aria-label={t('common.filters')} onSubmit={(e) => { e.preventDefault(); setApplied(referenceId.trim()); }}>
        <div className="field">
          <label htmlFor="audit-source">{t('audit.source')}</label>
          <select id="audit-source" value={source} onChange={(e) => setSource(e.target.value as 'complaint' | 'admin')}>
            <option value="complaint">{t('audit.sourceComplaint')}</option>
            <option value="admin">{t('audit.sourceAdmin')}</option>
          </select>
        </div>
        {source === 'complaint' ? (
          <div className="field">
            <label htmlFor="audit-ref">{t('complaint.reference')}</label>
            <input id="audit-ref" value={referenceId} onChange={(e) => setReferenceId(e.target.value)} placeholder={t('audit.refPlaceholder')} />
          </div>
        ) : null}
        <button className="button button--secondary" type="submit">{t('common.apply')}</button>
      </form>
      <FormError message={error?.form} requestId={error?.requestId} />
      <DataTable
        caption={t('audit.caption')}
        rows={rows}
        rowKey={(r) => r.id}
        empty={t('audit.none')}
        columns={[
          { key: 'when', header: t('audit.when'), rowHeader: true, cell: (r) => <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time> },
          {
            key: 'what',
            header: t('audit.what'),
            cell: (r) =>
              r.source === 'complaint'
                ? `${t(`events.${r.type}`)}${r.toStatus ? ` - ${t(`status.${r.toStatus}`)}` : ''}${r.reasonCode ? ` (${t(`reasons.${r.reasonCode}`)})` : ''}`
                : t(`adminActions.${r.action}`),
          },
          { key: 'ref', header: t('audit.target'), cell: (r) => (r.referenceId ? <Link to={`/admin/g/${r.referenceId}`}>{r.referenceId}</Link> : r.targetType ? t(`audit.targets.${r.targetType}`) : '') },
          { key: 'actor', header: t('audit.actor'), cell: (r) => t(`roles.${r.actorRole}`) },
        ]}
      />
      {cursor ? (
        <button type="button" className="button button--secondary" onClick={() => void loadMore(cursor)}>{t('common.loadMore')}</button>
      ) : null}
    </>
  );
}

import { useTranslation } from 'react-i18next';
import { ComplaintTable } from '../../components/ComplaintTable';
import { PageTitle } from '../../components/PageTitle';

export default function AdminHome() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle>{t('admin.title')}</PageTitle>
      <section aria-labelledby="unrouted">
        <h2 id="unrouted">{t('admin.unrouted')}</h2>
        <p className="hint">{t('admin.unroutedHelp')}</p>
        <ComplaintTable caption={t('admin.unroutedCaption')} filters={{ unrouted: true }} basePath="/admin" />
      </section>
      <section aria-labelledby="all">
        <h2 id="all">{t('admin.all')}</h2>
        <ComplaintTable caption={t('admin.allCaption')} filters={{}} basePath="/admin" />
      </section>
    </>
  );
}

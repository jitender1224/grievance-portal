import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ComplaintTable } from '../../components/ComplaintTable';
import { PageTitle } from '../../components/PageTitle';

export default function MyGrievances() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle>{t('citizen.title')}</PageTitle>
      <p>
        <Link className="button" to="/citizen/new">{t('nav.newGrievance')}</Link>
      </p>
      <ComplaintTable caption={t('citizen.caption')} filters={{}} basePath="/citizen" />
    </>
  );
}

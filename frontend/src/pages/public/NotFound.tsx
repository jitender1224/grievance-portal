import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PageTitle } from '../../components/PageTitle';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle>{t('errors.notFoundTitle')}</PageTitle>
      <p>{t('errors.notFoundText')}</p>
      <p>
        <Link to="/">{t('nav.home')}</Link>
      </p>
    </>
  );
}

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PageTitle } from '../../components/PageTitle';

export default function Home() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle>{t('home.title')}</PageTitle>
      <p className="lead">{t('home.intro')}</p>
      <ol className="steps">
        <li>{t('home.step1')}</li>
        <li>{t('home.step2')}</li>
        <li>{t('home.step3')}</li>
      </ol>
      <p className="actions">
        <Link className="button" to="/register">{t('nav.register')}</Link>
        <Link className="button button--secondary" to="/login">{t('nav.login')}</Link>
      </p>
    </>
  );
}

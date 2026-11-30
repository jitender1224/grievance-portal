import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PageTitle } from '../../components/PageTitle';

const SECTIONS: [string, [string, string][]][] = [
  ['sitemap.public', [['/', 'nav.home'], ['/login', 'nav.login'], ['/register', 'nav.register'], ['/forgot-password', 'login.forgot']]],
  ['sitemap.citizen', [['/citizen', 'nav.myGrievances'], ['/citizen/new', 'nav.newGrievance']]],
  ['sitemap.officer', [['/officer', 'nav.queue']]],
  ['sitemap.admin', [['/admin', 'nav.adminHome'], ['/admin/departments', 'nav.departments'], ['/admin/officers', 'nav.officers'], ['/admin/audit', 'nav.audit'], ['/admin/metrics', 'nav.metrics']]],
  ['sitemap.info', [['/privacy', 'footer.privacy'], ['/terms', 'footer.terms'], ['/help', 'footer.help'], ['/accessibility', 'footer.accessibility'], ['/contact', 'footer.contact']]],
];

export default function Sitemap() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle>{t('footer.sitemap')}</PageTitle>
      {SECTIONS.map(([heading, links]) => (
        <section key={heading} aria-labelledby={heading}>
          <h2 id={heading}>{t(heading)}</h2>
          <ul>
            {links.map(([to, key]) => (
              <li key={to}>
                <Link to={to}>{t(key)}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

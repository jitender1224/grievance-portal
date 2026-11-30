import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { HOME_FOR, useSession } from '../auth/session';
import i18n, { applyLanguage, currentLang, LANGS, LANGUAGE_NAMES } from '../i18n';
import { Emblem } from './Emblem';
import { useAnnounce } from './LiveRegion';

function LanguageSwitcher() {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const lang = currentLang();
  return (
    <div className="lang-switch" role="group" aria-label={t('layout.language')}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          className="button button--ghost"
          aria-pressed={lang === l}
          onClick={() => {
            void applyLanguage(l).then(() => announce(i18n.t('layout.languageChanged', { language: LANGUAGE_NAMES[l] })));
          }}
        >
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

function MainNav() {
  const { t } = useTranslation();
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const links: [string, string][] = !user
    ? [
        ['/', 'nav.home'],
        ['/login', 'nav.login'],
        ['/register', 'nav.register'],
      ]
    : user.role === 'CITIZEN'
      ? [
          ['/citizen', 'nav.myGrievances'],
          ['/citizen/new', 'nav.newGrievance'],
        ]
      : user.role === 'OFFICER'
        ? [['/officer', 'nav.queue']]
        : [
            ['/admin', 'nav.adminHome'],
            ['/admin/departments', 'nav.departments'],
            ['/admin/officers', 'nav.officers'],
            ['/admin/audit', 'nav.audit'],
            ['/admin/metrics', 'nav.metrics'],
          ];
  return (
    <nav aria-label={t('nav.label')} className="main-nav">
      <ul>
        {links.map(([to, key]) => (
          <li key={to}>
            <NavLink to={to} end>
              {t(key)}
            </NavLink>
          </li>
        ))}
        {user ? (
          <li>
            <button
              type="button"
              className="link-button"
              onClick={() =>
                void logout().then(() => {
                  announce(t('auth.loggedOut'));
                  void navigate('/');
                })
              }
            >
              {t('nav.logout')}
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

/** App shell: skip link, GIGW header identity, navigation, main, GIGW footer (P5, P6, knowledge/frontend.md). */
export function Layout() {
  const { t } = useTranslation();
  const { user } = useSession();
  const orgName = (currentLang() === 'hi' ? import.meta.env.VITE_ORG_NAME_HI : import.meta.env.VITE_ORG_NAME_EN) || t('layout.orgPlaceholder');
  return (
    <>
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          // Following a fragment does not move keyboard focus in every browser; focus <main> explicitly (WCAG 2.4.1).
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {t('layout.skip')}
      </a>
      <header className="site-header">
        <div className="container header-row">
          <Link to={user ? HOME_FOR[user.role] : '/'} className="identity">
            <Emblem />
            <span>
              <span className="org-name">{orgName}</span>
              <span className="app-name">{t('app.name')}</span>
            </span>
          </Link>
          <LanguageSwitcher />
        </div>
        <div className="container">
          <MainNav />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="container main">
        <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="site-footer">
        <div className="container">
          <nav aria-label={t('footer.label')}>
            <ul className="footer-links">
              <li><Link to="/privacy">{t('footer.privacy')}</Link></li>
              <li><Link to="/terms">{t('footer.terms')}</Link></li>
              <li><Link to="/help">{t('footer.help')}</Link></li>
              <li><Link to="/accessibility">{t('footer.accessibility')}</Link></li>
              <li><Link to="/contact">{t('footer.contact')}</Link></li>
              <li><Link to="/sitemap">{t('footer.sitemap')}</Link></li>
            </ul>
          </nav>
          <p className="footer-meta">
            {t('footer.lastUpdated')} <time dateTime={__BUILD_DATE__}>{__BUILD_DATE__}</time>
          </p>
          <p className="footer-meta">{t('footer.owner', { org: orgName })}</p>
        </div>
      </footer>
    </>
  );
}

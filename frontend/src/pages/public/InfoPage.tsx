import { useTranslation } from 'react-i18next';
import { PageTitle } from '../../components/PageTitle';

export type InfoKey = 'privacy' | 'terms' | 'help' | 'accessibility' | 'contact';

/**
 * GIGW 3.0 footer pages (P5). Texts are placeholders until legal and the department supply them (plan 04 open questions);
 * each page says so, and shows its last-reviewed date.
 */
export default function InfoPage({ page }: { page: InfoKey }) {
  const { t } = useTranslation();
  const paragraphs = t(`pages.${page}.paragraphs`, { returnObjects: true }) as string[];
  return (
    <article>
      <PageTitle>{t(`pages.${page}.title`)}</PageTitle>
      <p className="notice">{t('pages.draftNotice')}</p>
      {paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <p className="hint">
        {t('footer.lastUpdated')} <time dateTime={__BUILD_DATE__}>{__BUILD_DATE__}</time>
      </p>
    </article>
  );
}

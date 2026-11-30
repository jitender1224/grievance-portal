import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

/**
 * The page's single <h1>. After client-side navigation it takes focus so screen readers announce the new page
 * (knowledge/frontend.md). On the first page of a visit (router location key "default") it does not, so the first Tab
 * still reaches the skip link.
 */
export function PageTitle({ children, title }: { children: ReactNode; title?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const { t } = useTranslation();
  const { key } = useLocation();
  // Once per navigation; re-renders (language change, data load) must not steal focus.
  useEffect(() => {
    if (key !== 'default') ref.current?.focus();
  }, [key]);
  useEffect(() => {
    const text = title ?? ref.current?.textContent ?? '';
    document.title = `${text} - ${t('app.name')}`;
  }, [title, t]);
  return (
    <h1 ref={ref} tabIndex={-1} className="page-title">
      {children}
    </h1>
  );
}

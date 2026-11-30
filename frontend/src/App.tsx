import { lazy, type ReactNode } from 'react';
import { BrowserRouter, useRoutes, type RouteObject } from 'react-router';
import type { Role } from '@grievance/shared';
import { RequireRole } from './auth/RequireRole';
import { SessionProvider } from './auth/session';
import { Layout } from './components/Layout';
import { LiveRegionProvider } from './components/LiveRegion';

// Every page is its own lazy chunk, so the first load stays inside the JS budget (plan 04 J6).
const Home = lazy(() => import('./pages/public/Home'));
const Login = lazy(() => import('./pages/public/Login'));
const Register = lazy(() => import('./pages/public/Register'));
const ForgotPassword = lazy(() => import('./pages/public/ForgotPassword'));
const ChangePassword = lazy(() => import('./pages/public/ChangePassword'));
const InfoPage = lazy(() => import('./pages/public/InfoPage'));
const Sitemap = lazy(() => import('./pages/public/Sitemap'));
const NotFound = lazy(() => import('./pages/public/NotFound'));
const MyGrievances = lazy(() => import('./pages/citizen/MyGrievances'));
const NewGrievance = lazy(() => import('./pages/citizen/NewGrievance'));
const Queue = lazy(() => import('./pages/officer/Queue'));
const ComplaintDetail = lazy(() => import('./pages/common/ComplaintDetail'));
const AdminHome = lazy(() => import('./pages/admin/AdminHome'));
const Departments = lazy(() => import('./pages/admin/Departments'));
const Officers = lazy(() => import('./pages/admin/Officers'));
const Audit = lazy(() => import('./pages/admin/Audit'));
const Metrics = lazy(() => import('./pages/admin/Metrics'));

const guard = (roles: Role[], el: ReactNode) => <RequireRole roles={roles}>{el}</RequireRole>;

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/login', element: <Login /> },
      { path: '/register', element: <Register /> },
      { path: '/forgot-password', element: <ForgotPassword /> },
      { path: '/change-password', element: <ChangePassword /> },
      { path: '/privacy', element: <InfoPage page="privacy" /> },
      { path: '/terms', element: <InfoPage page="terms" /> },
      { path: '/help', element: <InfoPage page="help" /> },
      { path: '/accessibility', element: <InfoPage page="accessibility" /> },
      { path: '/contact', element: <InfoPage page="contact" /> },
      { path: '/sitemap', element: <Sitemap /> },
      { path: '/citizen', element: guard(['CITIZEN'], <MyGrievances />) },
      { path: '/citizen/new', element: guard(['CITIZEN'], <NewGrievance />) },
      { path: '/citizen/g/:ref', element: guard(['CITIZEN'], <ComplaintDetail />) },
      { path: '/officer', element: guard(['OFFICER'], <Queue />) },
      { path: '/officer/g/:ref', element: guard(['OFFICER'], <ComplaintDetail />) },
      { path: '/admin', element: guard(['ADMIN'], <AdminHome />) },
      { path: '/admin/g/:ref', element: guard(['ADMIN'], <ComplaintDetail />) },
      { path: '/admin/departments', element: guard(['ADMIN'], <Departments />) },
      { path: '/admin/officers', element: guard(['ADMIN'], <Officers />) },
      { path: '/admin/audit', element: guard(['ADMIN'], <Audit />) },
      { path: '/admin/metrics', element: guard(['ADMIN'], <Metrics />) },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LiveRegionProvider>
      <SessionProvider>{children}</SessionProvider>
    </LiveRegionProvider>
  );
}

/** Declarative router (no data APIs are used), which keeps the first-load bundle smaller. */
export function AppRoutes() {
  return useRoutes(routes);
}

export default function App() {
  return (
    <Providers>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </Providers>
  );
}

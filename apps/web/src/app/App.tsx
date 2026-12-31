import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthLayout, AuthLink } from '../features/auth/AuthLayout';
import { CompleteRegistrationPage } from '../features/auth/CompleteRegistrationPage';
import { RequireSignedIn, RequireSignedOut } from '../features/auth/guards';
import { RegisterPage } from '../features/auth/RegisterPage';
import { SignInPage } from '../features/auth/SignInPage';
import { HomePage } from '../features/home/HomePage';
import { I18nProvider, useI18n } from '../i18n/i18n';

function NotFoundPage() {
  const { t } = useI18n();
  return (
    <AuthLayout title={t.notFound.title}>
      <AuthLink to="/">{t.notFound.back}</AuthLink>
    </AuthLayout>
  );
}

export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route element={<RequireSignedIn />}>
              <Route index element={<HomePage />} />
            </Route>
            <Route element={<RequireSignedOut />}>
              <Route path="sign-in" element={<SignInPage />} />
              <Route path="register" element={<RegisterPage />} />
            </Route>
            {/* Open to everyone: the link may be opened while another account is signed in. */}
            <Route path="complete-registration" element={<CompleteRegistrationPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </I18nProvider>
  );
}

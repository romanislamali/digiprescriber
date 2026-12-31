import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthLayout, AuthLink } from '../features/auth/AuthLayout';
import { ForgotPasswordPage, RegisterPage } from '../features/auth/EmailRequestPage';
import { RequireSignedIn, RequireSignedOut } from '../features/auth/guards';
import { CompleteRegistrationPage, ResetPasswordPage } from '../features/auth/NewPasswordPage';
import { SignInPage } from '../features/auth/SignInPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { WorkspaceGate } from '../features/workspace/WorkspaceGate';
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
              <Route element={<WorkspaceGate />}>
                <Route index element={<DashboardPage />} />
              </Route>
            </Route>
            <Route element={<RequireSignedOut />}>
              <Route path="sign-in" element={<SignInPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
            </Route>
            {/* Open to everyone: these links may be opened while another account is signed in. */}
            <Route path="complete-registration" element={<CompleteRegistrationPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </I18nProvider>
  );
}

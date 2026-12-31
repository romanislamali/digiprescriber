import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthLayout, AuthLink } from '../features/auth/AuthLayout';
import { ForgotPasswordPage, RegisterPage } from '../features/auth/EmailRequestPage';
import { RequireSignedIn, RequireSignedOut } from '../features/auth/guards';
import { CompleteRegistrationPage, ResetPasswordPage } from '../features/auth/NewPasswordPage';
import { SignInPage } from '../features/auth/SignInPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { PatientListPage } from '../features/patients/PatientListPage';
import { EditPatientPage, NewPatientPage, PatientPage } from '../features/patients/PatientPages';
import { DraftPage } from '../features/prescriptions/DraftPage';
import { WorkspaceGate } from '../features/workspace/WorkspaceGate';
import { setSession } from '../features/auth/session';
import { I18nProvider, useI18n } from '../i18n/i18n';
import { ApiError } from '../lib/api';

function NotFoundPage() {
  const { t } = useI18n();
  return (
    <AuthLayout title={t.notFound.title}>
      <AuthLink to="/">{t.notFound.back}</AuthLink>
    </AuthLayout>
  );
}

/** When a session ends, everything loaded is dropped and the guard shows the sign-in page. */
function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'SIGN_IN_REQUIRED') setSession(client, null);
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: false } },
  });
  return client;
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route element={<RequireSignedIn />}>
              <Route element={<WorkspaceGate />}>
                <Route index element={<DashboardPage />} />
                <Route path="patients">
                  <Route index element={<PatientListPage />} />
                  <Route path="new" element={<NewPatientPage />} />
                  <Route path=":id" element={<PatientPage />} />
                  <Route path=":id/edit" element={<EditPatientPage />} />
                </Route>
                <Route path="prescriptions/:id" element={<DraftPage />} />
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

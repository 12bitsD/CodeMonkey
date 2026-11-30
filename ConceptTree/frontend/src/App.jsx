import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { AppProvider } from "./contexts/AppContext";
import { ToastProvider } from "./contexts/ToastContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import { GraphPage, HomePage, MyLearningPage } from "./pages";
import AuthPage from "./pages/AuthPage";
import PasswordResetPage from "./pages/PasswordResetPage";
import DeepLearnPage from "./pages/DeepLearnPage";
import CompletionNotePage from "./pages/CompletionNotePage";
import ProtectedRoute from "./components/common/ProtectedRoute";
import AppErrorBoundary from "./components/common/AppErrorBoundary";
import DataSyncStatusBanner from "./components/common/DataSyncStatusBanner";

const ADMIN_PAGE = lazy(() => import("./pages/admin/AdminPage"));

const AdminFallback = () => (
  <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
    正在加载管理员后台…
  </div>
);

const withProtection = (element) => (
  <ProtectedRoute>{element}</ProtectedRoute>
);

const PublicApplication = () => (
  <AppProvider>
    <DataSyncStatusBanner />
    <Routes>
      <Route path="/auth" element={<AuthPage />} />
      <Route path="/forgot-password" element={<PasswordResetPage />} />
      <Route path="/reset-password" element={<PasswordResetPage />} />
      <Route path="/" element={<HomePage />} />
      <Route path="/graph/:planId" element={withProtection(<GraphPage />)} />
      <Route
        path="/my-learning"
        element={withProtection(<MyLearningPage />)}
      />
      <Route
        path="/deep-learn/:planId/:nodeId"
        element={withProtection(<DeepLearnPage />)}
      />
      <Route
        path="/deep-learn/:planId/:nodeId/note/:noteId"
        element={withProtection(<CompletionNotePage />)}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </AppProvider>
);

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <AppErrorBoundary>
              <div
                className={
                  "min-h-screen overflow-hidden bg-[var(--color-canvas)] " +
                  "font-sans text-[var(--color-label)] antialiased " +
                  "selection:bg-zinc-200 selection:text-zinc-950"
                }
              >
                <Routes>
                  <Route
                    path="/admin/*"
                    element={withProtection(
                      <Suspense fallback={<AdminFallback />}>
                        <ADMIN_PAGE />
                      </Suspense>,
                    )}
                  />
                  <Route path="*" element={<PublicApplication />} />
                </Routes>
              </div>
            </AppErrorBoundary>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}

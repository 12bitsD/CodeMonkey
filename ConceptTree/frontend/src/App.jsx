import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { AppProvider } from './contexts/AppContext';
import { ToastProvider } from './contexts/ToastContext';
const HomePage = React.lazy(() => import('./pages/HomePage'));
const GraphPage = React.lazy(() => import('./pages/GraphPage'));
const MyLearningPage = React.lazy(() => import('./pages/MyLearningPage'));
const AuthPage = React.lazy(() => import('./pages/AuthPage'));
const PasswordResetPage = React.lazy(() => import('./pages/PasswordResetPage'));
const DeepLearnPage = React.lazy(() => import('./pages/DeepLearnPage'));
const CompletionNotePage = React.lazy(() => import('./pages/CompletionNotePage'));
const AdminPage = React.lazy(() => import('./pages/AdminPage'));
import ProtectedRoute from './components/common/ProtectedRoute';
import AppErrorBoundary from './components/common/AppErrorBoundary';
import DataSyncStatusBanner from './components/common/DataSyncStatusBanner';
import { LanguageProvider } from './contexts/LanguageContext';

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <ToastProvider>
          <AppProvider>
            <BrowserRouter>
              <AppErrorBoundary>
                <div className="min-h-screen overflow-hidden bg-[var(--color-canvas)] font-sans text-[var(--color-label)] selection:bg-zinc-200 selection:text-zinc-950 antialiased">
                  <DataSyncStatusBanner />
                  <React.Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-[var(--color-label-tertiary)]">Loading…</div>}>
                  <Routes>
                  <Route path="/auth" element={<AuthPage />} />
                  <Route path="/forgot-password" element={<PasswordResetPage />} />
                  <Route path="/reset-password" element={<PasswordResetPage />} />
                  <Route path="/" element={<HomePage />} />
                  <Route 
                    path="/graph/:planId" 
                    element={
                      <ProtectedRoute>
                        <GraphPage />
                      </ProtectedRoute>
                    } 
                  />
                  <Route
                    path="/my-learning"
                    element={
                      <ProtectedRoute>
                        <MyLearningPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/deep-learn/:planId/:nodeId"
                    element={
                      <ProtectedRoute>
                        <DeepLearnPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/deep-learn/:planId/:nodeId/note/:noteId"
                    element={
                      <ProtectedRoute>
                        <CompletionNotePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute>
                        <AdminPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                  </React.Suspense>
                </div>
              </AppErrorBoundary>
            </BrowserRouter>
          </AppProvider>
        </ToastProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}

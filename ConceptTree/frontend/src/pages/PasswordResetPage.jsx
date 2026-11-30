import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LanguageToggle from '../components/common/LanguageToggle';
import { useLanguage } from '../contexts/LanguageContext';
import { authApi } from '../services/api';
import learningMapIllustration from '../assets/illustrations/learning-map.jpg';
import learningMasterMark from '../assets/branding/learningmaster-mark.png';
import './AuthPage.css';

export default function PasswordResetPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isReset = location.pathname === '/reset-password';
  const token = new URLSearchParams(location.hash.replace(/^#/, '')).get('token') || '';
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleRequest = async event => {
    event.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      setSuccess(true);
    } catch (reason) {
      setError(reason.message || t('auth.error.generic'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = async event => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError(t('auth.passwordMismatch'));
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError(t('auth.resetPasswordHint'));
      return;
    }
    setIsLoading(true);
    try {
      await authApi.resetPassword(token, newPassword, confirmPassword);
      setSuccess(true);
    } catch (reason) {
      setError(reason.message || t('auth.error.generic'));
    } finally {
      setIsLoading(false);
    }
  };

  return <div className="auth-v2 flex min-h-screen items-center justify-center bg-[var(--color-canvas)] p-5 sm:p-8">
    <div className="grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-20">
      <div className="hidden lg:block"><img src={learningMapIllustration} alt="" className="auth-illustration notion-illustration w-full" /></div>
      <div className="w-full max-w-md justify-self-center">
        <div className="mb-8 flex flex-col items-center text-center">
          <button type="button" aria-label="LearningMaster home" onClick={() => navigate('/')} className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white p-1.5 shadow-[0_4px_16px_#0f0f0f0a] ring-1 ring-black/[0.08]">
            <img src={learningMasterMark} alt="" className="h-full w-full object-contain" />
          </button>
          <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-[var(--color-label)]">LearningMaster</h1>
          <p className="text-[var(--color-label-secondary)]">{t('auth.subtitle')}</p>
          <LanguageToggle className="mt-5" />
        </div>
        <div className="auth-card rounded-xl border border-black/[0.12] bg-white p-6 shadow-[0_1px_2px_#37352f04] sm:p-8">
          <h2 className="mb-2 text-xl font-semibold text-zinc-900">{isReset ? t('auth.resetTitle') : t('auth.forgotTitle')}</h2>
          <p className="mb-6 text-sm leading-6 text-zinc-500">{isReset ? t('auth.resetHelp') : t('auth.forgotHelp')}</p>
          {success ? (
            <div role="status" className="rounded-lg bg-[#f3f6f0] px-4 py-4 text-sm leading-6 text-[#59654f]">
              <p>{isReset ? t('auth.resetSuccess') : t('auth.forgotSuccess')}</p>
              <button type="button" onClick={() => navigate('/auth')} className="mt-4 font-medium text-zinc-900 underline underline-offset-4">{t('auth.backLogin')}</button>
            </div>
          ) : isReset && !token ? (
            <div role="alert" className="text-sm text-zinc-600">
              <p>{t('auth.invalidReset')}</p>
              <button type="button" onClick={() => navigate('/forgot-password')} className="mt-4 font-medium text-zinc-900 underline underline-offset-4">{t('auth.forgotTitle')}</button>
            </div>
          ) : (
            <form onSubmit={isReset ? handleReset : handleRequest} className="space-y-4">
              {!isReset && <div>
                <label htmlFor="reset-email" className="mb-2 block text-sm font-medium text-zinc-700">{t('auth.email')}</label>
                <input id="reset-email" type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={isLoading} className="apple-input w-full rounded-lg px-4 py-3 outline-none" placeholder="your@email.com" />
              </div>}
              {isReset && <>
                <div>
                  <label htmlFor="new-password" className="mb-2 block text-sm font-medium text-zinc-700">{t('auth.newPassword')}</label>
                  <input id="new-password" type="password" required autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} disabled={isLoading} className="apple-input w-full rounded-lg px-4 py-3 outline-none" />
                </div>
                <div>
                  <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-zinc-700">{t('auth.confirmPassword')}</label>
                  <input id="confirm-password" type="password" required autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} disabled={isLoading} className="apple-input w-full rounded-lg px-4 py-3 outline-none" />
                </div>
              </>}
              {error && <div role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}
              <button type="submit" disabled={isLoading} className="mt-2 min-h-11 w-full rounded-lg bg-[#202020] py-3 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-black active:scale-[0.98] disabled:opacity-50">
                {isLoading ? t('auth.processing') : isReset ? t('auth.resetSubmit') : t('auth.sendReset')}
              </button>
            </form>
          )}
          {!success && <button type="button" onClick={() => navigate('/auth')} className="mt-6 w-full text-center text-sm text-zinc-500 hover:text-zinc-900">{t('auth.backLogin')}</button>}
        </div>
      </div>
    </div>
  </div>;
}

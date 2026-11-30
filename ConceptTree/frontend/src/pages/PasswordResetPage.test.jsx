import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { forgotPasswordMock, resetPasswordMock } = vi.hoisted(() => ({
  forgotPasswordMock: vi.fn(),
  resetPasswordMock: vi.fn(),
}));

vi.mock('../services/api', () => ({
  authApi: { forgotPassword: forgotPasswordMock, resetPassword: resetPasswordMock },
}));
vi.mock('../contexts/LanguageContext', () => ({
  useLanguage: () => ({ t: key => key }),
}));

import PasswordResetPage from './PasswordResetPage.jsx';

describe('PasswordResetPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgotPasswordMock.mockResolvedValue({ message: 'sent' });
    resetPasswordMock.mockResolvedValue({ message: 'updated' });
  });

  it('requests a reset email without revealing account existence', async () => {
    render(<MemoryRouter initialEntries={['/forgot-password']}><PasswordResetPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText('auth.email'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'auth.sendReset' }));

    await waitFor(() => expect(forgotPasswordMock).toHaveBeenCalledWith('user@example.com'));
    expect(screen.getByText('auth.forgotSuccess')).toBeInTheDocument();
  });

  it('submits the token and matching new passwords', async () => {
    render(<MemoryRouter initialEntries={['/reset-password#token=abc123']}><PasswordResetPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText('auth.newPassword'), { target: { value: 'NewPass123' } });
    fireEvent.change(screen.getByLabelText('auth.confirmPassword'), { target: { value: 'NewPass123' } });
    fireEvent.click(screen.getByRole('button', { name: 'auth.resetSubmit' }));

    await waitFor(() => expect(resetPasswordMock).toHaveBeenCalledWith('abc123', 'NewPass123', 'NewPass123'));
    expect(screen.getByText('auth.resetSuccess')).toBeInTheDocument();
  });
});

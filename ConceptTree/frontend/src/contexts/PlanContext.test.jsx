import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { profileUpdateMock, toastApi } = vi.hoisted(() => ({
  profileUpdateMock: vi.fn(),
  toastApi: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('../services/api', () => ({
  userProfileApi: {
    get: vi.fn().mockResolvedValue({ occupation: '初始', abilities: [], masteredKnowledge: [] }),
    update: profileUpdateMock,
  },
  plansApi: { list: vi.fn().mockResolvedValue([]) },
}));
vi.mock('./AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, isLoading: false }) }));
vi.mock('./ToastContext', () => ({ useToast: () => toastApi }));

import { PlanProvider, usePlanContext } from './PlanContext.jsx';

function Probe() {
  const { userProfile, actions } = usePlanContext();
  return <>
    <output data-testid="occupation">{userProfile.occupation}</output>
    <button onClick={() => actions.setUserProfile({ ...userProfile, occupation: '旧请求' })}>save old</button>
    <button onClick={() => actions.setUserProfile({ ...userProfile, occupation: '新请求' })}>save new</button>
  </>;
}

describe('PlanContext profile updates', () => {
  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('keeps the newest optimistic profile when responses arrive out of order', async () => {
    const pending = [];
    profileUpdateMock.mockImplementation(payload => new Promise(resolve => pending.push({ payload, resolve })));
    render(<PlanProvider><Probe /></PlanProvider>);
    await waitFor(() => expect(screen.getByTestId('occupation')).toHaveTextContent('初始'));

    fireEvent.click(screen.getByRole('button', { name: 'save old' }));
    fireEvent.click(screen.getByRole('button', { name: 'save new' }));
    expect(screen.getByTestId('occupation')).toHaveTextContent('新请求');
    await waitFor(() => expect(pending).toHaveLength(2));

    pending[1].resolve(pending[1].payload);
    await waitFor(() => expect(screen.getByTestId('occupation')).toHaveTextContent('新请求'));
    pending[0].resolve(pending[0].payload);
    await waitFor(() => expect(screen.getByTestId('occupation')).toHaveTextContent('新请求'));
  });
});

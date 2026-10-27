import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminPage from './AdminPage.jsx';

const { getOverviewMock, getUsersMock, navigateMock } = vi.hoisted(() => ({
  getOverviewMock: vi.fn(),
  getUsersMock: vi.fn(),
  navigateMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }));
vi.mock('../services/api', () => ({
  adminApi: { getOverview: getOverviewMock, getUsers: getUsersMock },
}));

const overview = {
  summary: { totalUsers: 42, adminUsers: 1, totalPlans: 12, activePlans: 8, totalNodes: 90, masteredNodes: 36, totalNotes: 18, weeklySessions: 21 },
  trend: [{ date: '2026-10-28', sessions: 3 }],
  distribution: [{ domain: '编程', count: 4, percentage: 100 }],
};
const users = {
  items: [{ id: 'u_1', email: 'admin@example.com', role: 'admin', planCount: 3, masteredNodes: 8, noteCount: 2, lastActiveAt: null }],
  pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
};

describe('AdminPage', () => {
  afterEach(() => vi.clearAllMocks());

  it('renders real overview and user data', async () => {
    getOverviewMock.mockResolvedValue(overview);
    getUsersMock.mockResolvedValue(users);
    render(<AdminPage />);
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('admin@example.com')).toBeInTheDocument();
    expect(screen.getByText('学习趋势')).toBeInTheDocument();
    expect(screen.getByText('编程')).toBeInTheDocument();
  });

  it('shows an access boundary instead of user data on 403', async () => {
    getOverviewMock.mockRejectedValue({ status: 403 });
    getUsersMock.mockResolvedValue(users);
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByText('需要管理员权限')).toBeInTheDocument());
    expect(screen.queryByText('admin@example.com')).not.toBeInTheDocument();
  });
});

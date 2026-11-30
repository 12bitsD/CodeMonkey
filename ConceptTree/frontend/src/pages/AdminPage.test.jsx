import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminPage from './AdminPage.jsx';

const { getOverviewMock, getUsersMock, getContentMock, navigateMock } = vi.hoisted(() => ({
  getOverviewMock: vi.fn(),
  getUsersMock: vi.fn(),
  getContentMock: vi.fn(),
  navigateMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }));
vi.mock('../services/api', () => ({
  adminApi: { getOverview: getOverviewMock, getUsers: getUsersMock, getContent: getContentMock },
}));

const overview = {
  summary: { totalUsers: 42, adminUsers: 1, totalPlans: 12, activePlans: 8, pausedPlans: 2, archivedPlans: 2, completedPlans: 1, totalNodes: 90, masteredNodes: 36, totalNotes: 18, totalSessions: 64, todaySessions: 5, weeklySessions: 21, weeklyNewUsers: 4, weeklyNewNotes: 3 },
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
    for (const label of ['管理员', '进行中计划', '知识节点', '本周学习记录', '已完成计划', '已暂停计划', '已归档计划', '累计学习记录', '今日学习记录', '本周新增用户', '本周新增笔记', '节点掌握率']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it('opens every admin navigation item with real resource queries', async () => {
    getOverviewMock.mockResolvedValue(overview);
    getUsersMock.mockResolvedValue(users);
    getContentMock.mockImplementation(resource => Promise.resolve({
      items: resource === 'traces'
        ? [{ requestId: 'req-1', method: 'GET', path: '/api/admin/notes', statusCode: 200, durationMs: 12, timestamp: null }]
        : [{ id: 'p1', title: '深度学习基础', nodeCount: 8, noteCount: 2, ownerEmail: 'u@example.com', status: 'active', progress: 3, total: 8, lastAccessAt: null }],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    }));
    render(<AdminPage />);
    for (const label of ['用户管理', '学习计划', '知识节点', '学习笔记', '学习记录', 'Trace 请求追踪']) {
      expect(screen.getByRole('button', { name: label, exact: true })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: '学习计划', exact: true }));
    expect(await screen.findByText('深度学习基础')).toBeInTheDocument();
    expect(getContentMock).toHaveBeenCalledWith('plans', { query: '', page: 1, pageSize: 20 });
    fireEvent.click(screen.getByRole('button', { name: '学习记录', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: '学习计划', exact: true }));
    expect(getContentMock.mock.calls.filter(([resource]) => resource === 'plans')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Trace 请求追踪', exact: true }));
    expect(await screen.findByText('req-1')).toBeInTheDocument();
    expect(screen.getAllByText('/api/admin/notes')).toHaveLength(2);
    expect(getContentMock).toHaveBeenCalledWith('traces', { query: '', page: 1, pageSize: 20 });
  });

  it('does not overlap overview polling requests', async () => {
    vi.useFakeTimers();
    try {
      getOverviewMock.mockReturnValue(new Promise(() => {}));
      getUsersMock.mockResolvedValue(users);
      render(<AdminPage />);
      expect(getOverviewMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(60000);
        await Promise.resolve();
      });

      expect(getOverviewMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an access boundary instead of user data on 403', async () => {
    getOverviewMock.mockRejectedValue({ status: 403 });
    getUsersMock.mockResolvedValue(users);
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByText('需要管理员权限')).toBeInTheDocument());
    expect(screen.queryByText('admin@example.com')).not.toBeInTheDocument();
  });
});

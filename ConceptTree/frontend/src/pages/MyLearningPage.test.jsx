import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MyLearningPage from './MyLearningPage.jsx';

const { refreshNotesMock, navigateMock } = vi.hoisted(() => ({
  refreshNotesMock: vi.fn(),
  navigateMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }));
vi.mock('../components/common/WorkspaceShell', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/common/MarkdownContent', () => ({ default: ({ content }) => <div>{content}</div> }));
vi.mock('../contexts/PlanContext', () => ({
  usePlanContext: () => ({ userProfile: {}, plans: [], actions: {} }),
}));
vi.mock('../contexts/NoteContext', () => ({
  useNoteContext: () => ({ allNotes: [], actions: { refreshNotes: refreshNotesMock } }),
}));
vi.mock('../contexts/LanguageContext', () => ({
  useLanguage: () => ({
    language: 'zh-CN',
    t: key => ({
      'learning.tab.profile': '我的画像',
      'learning.tab.plans': '学习计划',
      'learning.tab.notes': '全部笔记',
      'learning.tab.stats': '学习统计',
      'learning.title': '我的学习',
    })[key] || key,
  }),
}));
vi.mock('../services/api', () => ({ statsApi: { getOverview: vi.fn(), getDistribution: vi.fn() } }));

describe('MyLearningPage notes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refreshNotesMock.mockResolvedValue([]);
  });

  it('refreshes notes whenever the notes tab is opened', async () => {
    render(<MyLearningPage />);

    fireEvent.click(screen.getByRole('button', { name: '全部笔记' }));

    await waitFor(() => expect(refreshNotesMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '学习计划' }));
    fireEvent.click(screen.getByRole('button', { name: '全部笔记' }));
    await waitFor(() => expect(refreshNotesMock).toHaveBeenCalledTimes(2));
  });
});

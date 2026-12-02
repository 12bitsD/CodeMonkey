import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MyLearningPage from './MyLearningPage.jsx';

const { refreshNotesMock, navigateMock, allNotesMock } = vi.hoisted(() => ({
  refreshNotesMock: vi.fn(),
  navigateMock: vi.fn(),
  allNotesMock: [],
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }));
vi.mock('../components/common/WorkspaceShell', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/common/MarkdownContent', () => ({ default: ({ content }) => <div>{content}</div> }));
vi.mock('../contexts/PlanContext', () => ({
  usePlanContext: () => ({ userProfile: {}, plans: [], actions: {} }),
}));
vi.mock('../contexts/NoteContext', () => ({
  useNoteContext: () => ({ allNotes: allNotesMock, actions: { refreshNotes: refreshNotesMock } }),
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
    allNotesMock.splice(0, allNotesMock.length);
    refreshNotesMock.mockResolvedValue([]);
  });

  it('opens the corresponding Deep Learn workspace from a completion note', async () => {
    allNotesMock.push({
      id: 'note-1',
      planId: 'p1',
      nodeId: 'n1',
      nodeName: '变量赋值',
      content: '总结\n[Deep Learn](/deep-learn/p1/n1)',
      date: '12/2',
    });
    render(<MyLearningPage />);

    fireEvent.click(screen.getByRole('button', { name: '全部笔记' }));
    fireEvent.click(await screen.findByText('变量赋值'));

    expect(navigateMock).toHaveBeenCalledWith('/deep-learn/p1/n1');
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

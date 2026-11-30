import { test, expect } from '@playwright/test';

function makeFakeToken() {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'test_user', email: 'test@test.com', exp: 9999999999 })
  ).toString('base64');
  return `${header}.${payload}.fake_sig`;
}

async function mockCommonApis(page) {
  await page.addInitScript((token) => {
    localStorage.setItem('concept_tree_token', token);
  }, makeFakeToken());

  await page.route('**/api/user/profile', async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          occupation: '',
          education: '',
          programmingLevel: '入门',
          mathLevel: '入门',
          abilities: [],
          masteredKnowledge: [],
        },
      },
    });
  });
  await page.route('**/api/plans', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { success: true, data: [] } });
    } else {
      await route.fulfill({
        json: { success: true, data: { id: 'p_mock_123', title: 'Test Plan' } },
      });
    }
  });
  await page.route('**/api/plans/**/graph', async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          nodes: [],
          edges: [],
          targetNodeId: null,
        },
      },
    });
  });
  await page.route('**/api/notes', async (route) => {
    await route.fulfill({ json: { success: true, data: [] } });
  });
  await page.route('**/api/ai/recommend-next', async (route) => {
    await route.fulfill({ json: { success: true, data: {} } });
  });
}

test.describe('ConceptTree Main Flow', () => {
  test('happy path: input → confirm modal → confirm → navigate to graph page', async ({ page }) => {
    await mockCommonApis(page);

    await page.route('**/api/ai/parse-goal', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            interpretation: '掌握React基础',
            backgroundSummary: [],
            suggestedNodeCount: 5,
            shouldSplit: false,
            splitSuggestions: null,
          },
        },
      });
    });

    await page.route('**/api/ai/generate-graph-v2', async (route) => {
      const events = [
        { type: 'skeleton', seq: 1, data: { nodes: [
          { id: 'n1', name: 'JSX', domain: '编程' },
          { id: 'n2', name: 'React组件', domain: '编程' },
        ], edges: [{ from_node: 'n1', to_node: 'n2' }], targetNodeId: 'n2', total_nodes: 2 } },
        { type: 'node_ready', seq: 2, data: { node_id: 'n1', why: 'JSX is foundational', what: ['JSX syntax'], mastery: ['Write a component'], prompt: 'Explain JSX', resources: [] } },
        { type: 'node_ready', seq: 3, data: { node_id: 'n2', why: 'Target', what: ['Components'], mastery: ['Build a form'], prompt: 'Explain React', resources: [] } },
        { type: 'integration_done', seq: 4, data: { revised_nodes: [] } },
        { type: 'done', seq: 5, data: {} },
      ];
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'X-Run-ID': 'run-happy' },
        body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
      });
    });

    await page.goto('/');

    await page.locator('textarea').fill('我想学React');
    await page.click('button:has-text("Create learning map")');

    await expect(page.locator('text=Interpreted goal')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('text=掌握React基础')).toBeVisible();

    await page.click('button:has-text("Create map")');

    await page.waitForURL('**/graph/p_mock_123', { timeout: 15000 });
    expect(page.url()).toContain('/graph/p_mock_123');
  });

  test('split suggestions: broad goal still opens confirmation modal', async ({ page }) => {
    await mockCommonApis(page);

    await page.route('**/api/ai/parse-goal', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            interpretation: '学习编程',
            backgroundSummary: [],
            suggestedNodeCount: 20,
            shouldSplit: true,
            splitSuggestions: [
              { title: '前端基础', description: 'HTML/CSS/JS入门', estimatedNodes: 8 },
              { title: 'Python编程', description: 'Python语法与实践', estimatedNodes: 7 },
            ],
          },
        },
      });
    });

    await page.goto('/');

    await page.locator('textarea').fill('我想学编程');
    await page.click('button:has-text("Create learning map")');

    await expect(page.locator('text=Interpreted goal')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('text=学习编程')).toBeVisible();

    await page.click('button:has-text("Edit input")');

    await expect(page.locator('text=Interpreted goal')).not.toBeVisible({ timeout: 3000 });
    await expect(page.locator('textarea')).toHaveValue('我想学编程');
  });

  test('v2 stream reconnect resumes after the last event and preserves plan content', async ({ page }) => {
    await mockCommonApis(page);
    await page.route('**/api/ai/parse-goal', route => route.fulfill({
      json: { success: true, data: { interpretation: '掌握React', backgroundSummary: [], suggestedNodeCount: 1, shouldSplit: false } },
    }));
    let generationCalls = 0;
    let resumedAfter = null;
    const runIds = [];
    let planBody = null;
    let planIdempotencyKey = null;
    await page.route('**/api/ai/generate-graph-v2', async route => {
      generationCalls += 1;
      runIds.push(route.request().headers()['x-run-id']);
      const skeleton = { type: 'skeleton', seq: 1, data: { nodes: [{ id: 'n1', name: 'JSX', domain: '编程' }], edges: [], targetNodeId: 'n1' } };
      const ready = { type: 'node_ready', seq: 2, data: { node_id: 'n1', why: 'Foundation', what: ['JSX syntax'], mastery: ['Write JSX'], prompt: 'Explain', resources: [] } };
      if (generationCalls === 1) {
        await route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream', 'X-Run-ID': 'run-recovery' },
          body: [skeleton, ready].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
        });
        return;
      }
      resumedAfter = route.request().headers()['last-event-id'];
      const remaining = [
        { type: 'integration_done', seq: 3, data: { revised_nodes: [] } },
        { type: 'done', seq: 4, data: {} },
      ];
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'X-Run-ID': 'run-recovery' },
        body: remaining.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
      });
    });
    await page.route('**/api/plans', async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { success: true, data: [] } });
        return;
      }
      planBody = JSON.parse(route.request().postData());
      planIdempotencyKey = route.request().headers()['idempotency-key'];
      await route.fulfill({ json: { success: true, data: { id: 'p_recovered', title: 'Recovered' } } });
    });

    await page.goto('/');
    await page.locator('textarea').fill('我想学React');
    await page.getByRole('button', { name: 'Create learning map' }).click();
    await page.getByRole('button', { name: 'Create map', exact: true }).click();
    await expect.poll(() => generationCalls).toBe(1);
    await expect(page.getByRole('button', { name: 'Create learning map' })).toBeVisible();

    await page.getByRole('button', { name: 'Create learning map' }).click();
    await page.getByRole('button', { name: 'Create map', exact: true }).click();
    await page.waitForURL('**/graph/p_recovered');

    expect(resumedAfter).toBe('2');
    expect(runIds[0]).toBe(runIds[1]);
    expect(planIdempotencyKey).toBe(runIds[0]);
    expect(planBody.nodes).toHaveLength(1);
    expect(planBody.nodes[0].what).toEqual(['JSX syntax']);
  });

  test('stats tab: shows fetched stats values and empty distribution', async ({ page }) => {
    const fakeToken = makeFakeToken();

    await page.addInitScript((token) => {
      localStorage.setItem('concept_tree_token', token);
    }, fakeToken);

    await page.route('**/api/user/profile', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            occupation: '',
            education: '',
            programmingLevel: '入门',
            mathLevel: '入门',
            abilities: [],
            masteredKnowledge: [],
          },
        },
      });
    });
    await page.route('**/api/plans', async (route) => {
      await route.fulfill({ json: { success: true, data: [] } });
    });
    await page.route('**/api/notes', async (route) => {
      await route.fulfill({ json: { success: true, data: [] } });
    });
    await page.route('**/api/stats/overview', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            summary: {
              completedPlans: 42,
              activePlans: 3,
              masteredNodes: 150,
              totalNotes: 10,
            },
          },
        },
      });
    });
    await page.route('**/api/stats/distribution', async (route) => {
      await route.fulfill({ json: { success: true, data: [] } });
    });

    await page.goto('/my-learning');

    await page.click('button:has-text("Insights")');

    await expect(page.getByText('42').first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('3').first()).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Knowledge areas' })).toBeVisible();
  });

  test('error state: 500 from parse-goal returns button to interactive state', async ({ page }) => {
    await mockCommonApis(page);

    await page.route('**/api/ai/parse-goal', async (route) => {
      await route.fulfill({
        status: 500,
        json: {
          success: false,
          error: { code: 'AI_SERVICE_ERROR', message: 'AI Service Error' },
        },
      });
    });

    await page.goto('/');
    await page.locator('textarea').fill('我想报错');
    await page.click('button:has-text("Create learning map")');

    await expect(page.locator('button:has-text("Create learning map")')).toBeEnabled({ timeout: 8000 });

    expect(page.url()).not.toContain('/graph');
  });

  test('generate-graph-v2 request includes userBackground when profile has abilities', async ({ page }) => {
    const fakeToken = makeFakeToken();
    await page.addInitScript((token) => {
      localStorage.setItem('concept_tree_token', token);
    }, fakeToken);

    await page.route('**/api/user/profile', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            occupation: '学生', education: '本科',
            programmingLevel: '入门', mathLevel: '无基础',
            abilities: ['JavaScript入门'],
            masteredKnowledge: ['变量', '函数'],
          },
        },
      });
    });
    await page.route('**/api/plans', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { success: true, data: [] } });
      } else {
        await route.fulfill({ json: { success: true, data: { id: 'p_bg_test', title: '测试' } } });
      }
    });
    await page.route('**/api/notes', async (route) => {
      await route.fulfill({ json: { success: true, data: [] } });
    });
    await page.route('**/api/ai/recommend-next', async (route) => {
      await route.fulfill({ json: { success: true, data: {} } });
    });
    await page.route('**/api/ai/parse-goal', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: { interpretation: '掌握React', backgroundSummary: [], suggestedNodeCount: 5, shouldSplit: false, splitSuggestions: null },
        },
      });
    });

    let capturedBody = null;
    await page.route('**/api/ai/generate-graph-v2', async (route) => {
      capturedBody = JSON.parse(route.request().postData());
      const events = [
        { type: 'skeleton', seq: 1, data: { nodes: [{ id: 'n1', name: 'JSX', domain: '编程' }], edges: [], targetNodeId: 'n1' } },
        { type: 'node_ready', seq: 2, data: { node_id: 'n1', why: '', what: [], mastery: [], prompt: '', resources: [] } },
        { type: 'integration_done', seq: 3, data: { revised_nodes: [] } },
        { type: 'done', seq: 4, data: {} },
      ];
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'X-Run-ID': 'run-background' },
        body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
      });
    });

    await page.goto('/');
    await page.locator('textarea').fill('我想学React');
    await page.click('button:has-text("Create learning map")');
    await expect(page.locator('text=掌握React')).toBeVisible({ timeout: 8000 });
    await page.click('button:has-text("Create map")');
    await page.waitForURL('**/graph/p_bg_test', { timeout: 15000 });

    expect(capturedBody).not.toBeNull();
    expect(capturedBody.userBackground).toBeDefined();
    expect(capturedBody.userBackground.abilities).toContain('JavaScript入门');
    expect(capturedBody.userBackground.masteredKnowledge).toContain('变量');
  });

  test('clarify-goal: small change shows modify suggestion', async ({ page }) => {
    const fakeToken = makeFakeToken();
    await page.addInitScript((token) => {
      localStorage.setItem('concept_tree_token', token);
    }, fakeToken);

    await page.route('**/api/user/profile', async (route) => {
      await route.fulfill({
        json: { success: true, data: { occupation: '', education: '', programmingLevel: '入门', mathLevel: '入门', abilities: [], masteredKnowledge: [] } },
      });
    });
    await page.route('**/api/plans', async (route) => {
      await route.fulfill({ json: { success: true, data: [{ id: 'p_test_plan', title: '学Python', status: 'active', progress: 0, total: 1 }] } });
    });
    await page.route('**/api/plans/**/graph', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: {
            nodes: [{ id: 'n1', name: 'Python基础', status: 'unlearned', x: 0, y: 0, why: '', what: [], mastery: [], prompt: '', resources: [], isTarget: true, domain: '编程' }],
            edges: [],
            targetNodeId: 'n1',
          },
        },
      });
    });
    await page.route('**/api/notes', async (route) => {
      await route.fulfill({ json: { success: true, data: [] } });
    });
    await page.route('**/api/ai/recommend-next', async (route) => {
      await route.fulfill({ json: { success: true, data: {} } });
    });
    await page.route('**/api/ai/clarify-goal', async (route) => {
      await route.fulfill({
        json: {
          success: true,
          data: { interpretation: '用Python做数据分析', isLargeChange: false, suggestion: 'modify', reason: '新目标是原目标的具体化' },
        },
      });
    });

    await page.goto('/graph/p_test_plan');
    await page.click('button[title="Edit goal"]');

    await expect(page.locator('text=Edit learning goal')).toBeVisible({ timeout: 5000 });
    await page.locator('textarea[placeholder*="updated learning goal"]').fill('学Python数据分析');
    await page.click('button:has-text("Analyze change")');

    await expect(page.locator('text=This is a focused adjustment')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('text=新目标是原目标的具体化')).toBeVisible();
  });

  test('toast appears when AI parse-goal returns 500 error', async ({ page }) => {
    await mockCommonApis(page);

    await page.route('**/api/ai/parse-goal', async (route) => {
      await route.fulfill({
        status: 500,
        json: { success: false, error: { code: 'AI_SERVICE_ERROR', message: 'Service unavailable' } },
      });
    });

    await page.goto('/');
    await page.locator('textarea').fill('触发错误');
    await page.click('button:has-text("Create learning map")');

    await expect(page.locator('text=Could not analyze the goal. Please try again.')).toBeVisible({ timeout: 5000 });
  });
});

import { test, expect } from '@playwright/test';

const EMPTY_PROFILE = {
  occupation: '',
  education: '',
  programmingLevel: '入门',
  mathLevel: '入门',
  abilities: [],
  masteredKnowledge: [],
};

function makeFakeToken() {
  const headerJson = JSON.stringify({ alg: 'HS256', typ: 'JWT' });
  const header = Buffer.from(headerJson).toString('base64');
  const payloadJson = JSON.stringify({
    sub: 'test_user',
    email: 'test@test.com',
    exp: 9999999999,
  });
  const payload = Buffer.from(payloadJson).toString('base64');
  return `${header}.${payload}.fake_sig`;
}

function makeGraphNode(id, name, overrides = {}) {
  return {
    id,
    name,
    status: 'unlearned',
    x: 0,
    y: 0,
    why: '',
    what: [],
    mastery: [],
    prompt: '',
    resources: [],
    isTarget: true,
    domain: '编程',
    ...overrides,
  };
}

async function authenticate(page) {
  await page.addInitScript((token) => {
    localStorage.setItem('concept_tree_token', token);
  }, makeFakeToken());
}

function mockJson(page, pattern, data) {
  return page.route(pattern, (route) =>
    route.fulfill({ json: { success: true, data } }),
  );
}

async function mockCommonApis(page) {
  await authenticate(page);
  await mockJson(page, '**/api/user/profile', EMPTY_PROFILE);

  await page.route('**/api/plans', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { success: true, data: [] } });
    } else {
      await route.fulfill({
        json: { success: true, data: { id: 'p_mock_123', title: 'Test Plan' } },
      });
    }
  });
  await mockJson(page, '**/api/plans/**/graph', {
    nodes: [],
    edges: [],
    targetNodeId: null,
  });
  await mockJson(page, '**/api/notes', []);
  await mockJson(page, '**/api/ai/recommend-next', {});
}

function mockParseGoal(page, data) {
  return mockJson(page, '**/api/ai/parse-goal', data);
}

test.describe('ConceptTree Main Flow', () => {
  test(
    'happy path: input → confirm modal → confirm → navigate to graph page',
    async ({ page }) => {
      await mockCommonApis(page);

      await mockParseGoal(page, {
        interpretation: '掌握React基础',
        backgroundSummary: [],
        suggestedNodeCount: 5,
        shouldSplit: false,
        splitSuggestions: null,
      });

      await mockJson(page, '**/api/ai/generate-graph', {
        interpretation: '掌握React基础',
        nodes: [
          makeGraphNode('n1', 'JSX', {
            x: -100,
            y: -100,
            why: 'JSX is foundational',
            what: ['JSX syntax'],
            mastery: ['Write a component'],
            prompt: 'Explain JSX',
            isTarget: false,
          }),
          makeGraphNode('n2', 'React组件', {
            why: 'Target',
            what: ['Components'],
            mastery: ['Build a form'],
            prompt: 'Explain React',
          }),
        ],
        edges: [{ from_node: 'n1', to_node: 'n2' }],
        targetNodeId: 'n2',
      });

      await page.goto('/');

      await page.locator('textarea').fill('我想学React');
      await page.click('button:has-text("Create learning map")');

      const interpreted = page.locator('text=Interpreted goal');
      await expect(interpreted).toBeVisible({ timeout: 8000 });
      await expect(page.locator('text=掌握React基础')).toBeVisible();

      await page.click('button:has-text("Create map")');

      await page.waitForURL('**/graph/p_mock_123', { timeout: 15000 });
      expect(page.url()).toContain('/graph/p_mock_123');
    },
  );

  test(
    'split suggestions: broad goal still opens confirmation modal',
    async ({ page }) => {
      await mockCommonApis(page);

      await mockParseGoal(page, {
        interpretation: '学习编程',
        backgroundSummary: [],
        suggestedNodeCount: 20,
        shouldSplit: true,
        splitSuggestions: [
          {
            title: '前端基础',
            description: 'HTML/CSS/JS入门',
            estimatedNodes: 8,
          },
          {
            title: 'Python编程',
            description: 'Python语法与实践',
            estimatedNodes: 7,
          },
        ],
      });

      await page.goto('/');

      await page.locator('textarea').fill('我想学编程');
      await page.click('button:has-text("Create learning map")');

      const interpreted = page.locator('text=Interpreted goal');
      await expect(interpreted).toBeVisible({ timeout: 8000 });
      await expect(page.locator('text=学习编程')).toBeVisible();

      await page.click('button:has-text("Edit input")');

      await expect(interpreted).not.toBeVisible({ timeout: 3000 });
      await expect(page.locator('textarea')).toHaveValue('我想学编程');
    },
  );

  test(
    'stats tab: shows fetched stats values and empty distribution',
    async ({ page }) => {
      await authenticate(page);
      await mockJson(page, '**/api/user/profile', EMPTY_PROFILE);
      await mockJson(page, '**/api/plans', []);
      await mockJson(page, '**/api/notes', []);
      await mockJson(page, '**/api/stats/overview', {
        summary: {
          completedPlans: 42,
          activePlans: 3,
          masteredNodes: 150,
          totalNotes: 10,
        },
      });
      await mockJson(page, '**/api/stats/distribution', []);

      await page.goto('/my-learning');

      await page.click('button:has-text("Insights")');

      await expect(page.getByText('42').first()).toBeVisible({
        timeout: 5000,
      });
      await expect(page.getByText('3').first()).toBeVisible();

      const heading = page.getByRole('heading', { name: 'Knowledge areas' });
      await expect(heading).toBeVisible();
    },
  );

  test(
    'error state: 500 from parse-goal returns button to interactive state',
    async ({ page }) => {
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

      const createButton = page.locator(
        'button:has-text("Create learning map")',
      );
      await expect(createButton).toBeEnabled({ timeout: 8000 });

      expect(page.url()).not.toContain('/graph');
    },
  );

  test(
    'generate-graph request includes userBackground when profile has abilities',
    async ({ page }) => {
      await authenticate(page);
      await mockJson(page, '**/api/user/profile', {
        occupation: '学生',
        education: '本科',
        programmingLevel: '入门',
        mathLevel: '无基础',
        abilities: ['JavaScript入门'],
        masteredKnowledge: ['变量', '函数'],
      });
      await page.route('**/api/plans', async (route) => {
        if (route.request().method() === 'GET') {
          await route.fulfill({ json: { success: true, data: [] } });
        } else {
          await route.fulfill({
            json: {
              success: true,
              data: { id: 'p_bg_test', title: '测试' },
            },
          });
        }
      });
      await mockJson(page, '**/api/notes', []);
      await mockJson(page, '**/api/ai/recommend-next', {});
      await mockParseGoal(page, {
        interpretation: '掌握React',
        backgroundSummary: [],
        suggestedNodeCount: 5,
        shouldSplit: false,
        splitSuggestions: null,
      });

      let capturedBody = null;
      await page.route('**/api/ai/generate-graph', async (route) => {
        capturedBody = JSON.parse(route.request().postData());
        await route.fulfill({
          json: {
            success: true,
            data: {
              interpretation: '掌握React',
              nodes: [makeGraphNode('n1', 'JSX')],
              edges: [],
              targetNodeId: 'n1',
            },
          },
        });
      });

      await page.goto('/');
      await page.locator('textarea').fill('我想学React');
      await page.click('button:has-text("Create learning map")');
      await expect(page.locator('text=掌握React')).toBeVisible({
        timeout: 8000,
      });
      await page.click('button:has-text("Create map")');
      await page.waitForURL('**/graph/p_bg_test', { timeout: 15000 });

      expect(capturedBody).not.toBeNull();
      expect(capturedBody.userBackground).toBeDefined();
      expect(capturedBody.userBackground.abilities).toContain('JavaScript入门');
      expect(capturedBody.userBackground.masteredKnowledge).toContain('变量');
    },
  );

  test(
    'clarify-goal: small change shows modify suggestion',
    async ({ page }) => {
      await authenticate(page);
      await mockJson(page, '**/api/user/profile', EMPTY_PROFILE);
      await mockJson(page, '**/api/plans', [
        {
          id: 'p_test_plan',
          title: '学Python',
          status: 'active',
          progress: 0,
          total: 1,
        },
      ]);
      await mockJson(page, '**/api/plans/**/graph', {
        nodes: [makeGraphNode('n1', 'Python基础')],
        edges: [],
        targetNodeId: 'n1',
      });
      await mockJson(page, '**/api/notes', []);
      await mockJson(page, '**/api/ai/recommend-next', {});
      await mockJson(page, '**/api/ai/clarify-goal', {
        interpretation: '用Python做数据分析',
        isLargeChange: false,
        suggestion: 'modify',
        reason: '新目标是原目标的具体化',
      });

      await page.goto('/graph/p_test_plan');
      await page.click('button[title="Edit goal"]');

      const dialogTitle = page.locator('text=Edit learning goal');
      await expect(dialogTitle).toBeVisible({ timeout: 5000 });
      const goalInput = page.locator(
        'textarea[placeholder*="updated learning goal"]',
      );
      await goalInput.fill('学Python数据分析');
      await page.click('button:has-text("Analyze change")');

      const hint = page.locator('text=This is a focused adjustment');
      await expect(hint).toBeVisible({ timeout: 8000 });
      await expect(page.locator('text=新目标是原目标的具体化')).toBeVisible();
    },
  );

  test(
    'toast appears when AI parse-goal returns 500 error',
    async ({ page }) => {
      await mockCommonApis(page);

      await page.route('**/api/ai/parse-goal', async (route) => {
        await route.fulfill({
          status: 500,
          json: {
            success: false,
            error: {
              code: 'AI_SERVICE_ERROR',
              message: 'Service unavailable',
            },
          },
        });
      });

      await page.goto('/');
      await page.locator('textarea').fill('触发错误');
      await page.click('button:has-text("Create learning map")');

      const errorText = page.locator(
        'text=Could not analyze the goal. Please try again.',
      );
      await expect(errorText).toBeVisible({ timeout: 5000 });
    },
  );
});

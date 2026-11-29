import { test, expect } from '@playwright/test';

const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC' +
  '0lEQVR42mP8/x8AAusB9Y9Z4QAAAABJRU5ErkJggg==';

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

function sse(events) {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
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

function mockEmptyShellApis(page, profile = {}) {
  return Promise.all([
    mockJson(page, '**/api/user/profile', profile),
    mockJson(page, '**/api/plans', []),
    mockJson(page, '**/api/notes', []),
    mockJson(page, '**/api/ai/recommend-next', {}),
  ]);
}

const DERIVATIVE_DIAGRAM = {
  version: 1,
  title: 'Derivative relationship',
  layout: 'flow',
  nodes: [
    {
      id: 'slope',
      title: 'Slope',
      summary: 'Average change',
      role: 'support',
      details: { key_points: ['Compare two points'] },
    },
    {
      id: 'derivative',
      title: 'Derivative',
      summary: 'Instantaneous change',
      role: 'core',
      details: {
        key_points: ['Take the limit'],
        example: 'Instantaneous velocity',
      },
    },
  ],
  edges: [
    {
      source: 'slope',
      target: 'derivative',
      relation: 'prerequisite',
      label: 'limit',
    },
  ],
};

const VISUAL_SESSION = {
  session_id: 's-visual',
  state: 'QUESTIONING',
  is_resumed: true,
  node_name: 'Derivatives',
  node_why: 'Understand change',
  what_list: ['Derivative'],
  concepts_status: { 0: 'current' },
  weak_points: [],
  current_concept_index: 0,
  recent_turns: [
    {
      id: 'diagram-1',
      role: 'assistant',
      kind: 'diagram',
      content: DERIVATIVE_DIAGRAM,
    },
    {
      id: 'offer-1',
      role: 'assistant',
      kind: 'illustration_offer',
      content: { caption: 'Show the tangent touching a curve' },
    },
    {
      id: 'questions-1',
      role: 'assistant',
      kind: 'questions',
      content: ['What does the derivative measure?'],
    },
  ],
};

async function verifyDiagramInteractions(page) {
  const titleLocator = page.getByText('Derivative relationship', {
    exact: true,
  });
  await expect(titleLocator).toBeVisible();
  const derivativeNode = page.getByRole('button', {
    name: /Derivative：Instantaneous change/,
  });
  await derivativeNode.click();
  const dialog = page.getByRole('dialog', { name: 'Derivative' });
  await expect(dialog).toContainText('Take the limit');
  const closeButton = page.getByRole('button', {
    name: /Close knowledge point details|关闭知识点详情/,
  });
  await closeButton.click();
  await expect(dialog).toBeHidden();

  const edgeLabelBox = await page
    .locator('svg text')
    .filter({ hasText: 'limit' })
    .boundingBox();
  const nodeBox = await derivativeNode.boundingBox();
  expect(edgeLabelBox).not.toBeNull();
  expect(nodeBox).not.toBeNull();
  expect(edgeLabelBox.y + edgeLabelBox.height).toBeLessThan(nodeBox.y);

  const canvas = page.getByTestId('teaching-diagram-canvas');
  const transformBefore = await canvas.evaluate((el) => el.style.transform);
  const zoomIn = page.getByRole('button', {
    name: /Zoom in diagram|放大图表/,
  });
  await zoomIn.click();
  await expect(canvas).not.toHaveAttribute('style', transformBefore);
}

async function verifyIllustrationAndPin(page, getRequestCount) {
  expect(getRequestCount()).toBe(0);
  const generateButton = page.getByRole('button', {
    name: /Generate demonstration|生成演示图/,
  });
  await generateButton.click();
  await expect(page.locator('img[src^="data:image/png"]')).toBeVisible();
  expect(getRequestCount()).toBe(1);

  const titleLocator = page.getByText('Derivative relationship', {
    exact: true,
  });
  await titleLocator.first().hover();
  await page.getByTitle(/Pin to concepts|钉到概念区/).first().click();
  const compactTitle = titleLocator.last();
  await expect(compactTitle).toBeVisible();
  const compactTitleBox = await compactTitle.boundingBox();
  expect(compactTitleBox.width).toBeGreaterThan(120);
}

test.describe('Deep Learn flow', () => {
  test(
    'renders an interactive diagram and generates an illustration only after confirmation',
    async ({ page }) => {
      let illustrationRequests = 0;
      await authenticate(page);
      await mockEmptyShellApis(page);
      await mockJson(page, '**/api/deep-learn/sessions', VISUAL_SESSION);
      const illustrationRoute =
        '**/api/deep-learn/sessions/s-visual/illustrations';
      await page.route(illustrationRoute, async (route) => {
        illustrationRequests += 1;
        await route.fulfill({
          json: {
            success: true,
            data: {
              id: 'image-1',
              source_offer_id: 'offer-1',
              url: ONE_PIXEL_PNG,
            },
          },
        });
      });

      await page.goto('/deep-learn/p-e2e/n-e2e');
      await verifyDiagramInteractions(page);
      await verifyIllustrationAndPin(page, () => illustrationRequests);
    },
  );

  test(
    'last concept answer shows comprehensive test confirmation directly',
    async ({ page }) => {
      const commands = [];
      await authenticate(page);
      await mockEmptyShellApis(page, {
        occupation: '',
        education: '',
        programmingLevel: 'beginner',
        mathLevel: 'beginner',
        abilities: [],
        masteredKnowledge: [],
      });

      await mockJson(page, '**/api/deep-learn/sessions', {
        session_id: 's-e2e',
        state: 'QUESTIONING',
        is_resumed: true,
        node_name: 'Mock Node',
        node_why: 'For e2e validation',
        what_list: ['Concept A', 'Concept B', 'Concept C'],
        concepts_status: { 0: 'done', 1: 'done' },
        weak_points: [],
        current_concept_index: 2,
        recent_turns: [
          { role: 'assistant', kind: 'text', content: 'Explain Concept C.' },
          {
            role: 'assistant',
            kind: 'questions',
            content: ['What is Concept C?'],
          },
        ],
      });

      const messageRoute = '**/api/deep-learn/sessions/s-e2e/message';
      await page.route(messageRoute, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: sse([
            {
              type: 'assessment',
              is_correct: true,
              explanation: 'Correct',
              feedback: 'Ready for final test.',
            },
            { type: 'concept_update', index: 2, status: 'done' },
            {
              type: 'state_change',
              from: 'EVALUATING',
              to: 'AI_ASSESSING_READINESS',
            },
            {
              type: 'state_change',
              from: 'AI_ASSESSING_READINESS',
              to: 'CONFIRMING_TEST',
            },
            {
              type: 'test_confirm_prompt',
              message: 'Ready for comprehensive test?',
              commands: ['confirm_test', 'not_ready'],
            },
            { type: 'done' },
          ]),
        });
      });

      const commandRoute = '**/api/deep-learn/sessions/s-e2e/command';
      await page.route(commandRoute, async (route) => {
        commands.push(JSON.parse(route.request().postData()).command);
        await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: sse([{ type: 'done' }]),
        });
      });

      await page.goto('/deep-learn/p-e2e/n-e2e');

      const conceptC = page.getByText('Concept C', { exact: true });
      await expect(conceptC).toBeVisible({ timeout: 8000 });
      await expect(page.getByText('2 / 3')).toBeVisible();

      const answerInput = page.locator('main textarea');
      await answerInput.fill('Concept C is the final concept.');
      await page.locator('main button:has(svg)').last().click();

      await expect(page.getByText('3 / 3')).toBeVisible({ timeout: 8000 });
      const prompt = page.getByText('Ready for comprehensive test?');
      await expect(prompt).toBeVisible();

      const startQuiz = page.getByRole('button', {
        name: 'Start quiz',
        exact: true,
      });
      await startQuiz.click();
      expect(commands).toEqual(['confirm_test']);
    },
  );

  test(
    'passing the final assessment opens the generated completion note',
    async ({ page }) => {
      await authenticate(page);
      await mockEmptyShellApis(page);
      await mockJson(page, '**/api/deep-learn/sessions', {
        session_id: 's-final',
        state: 'TESTING',
        is_resumed: true,
        node_name: 'Mock Node',
        node_why: 'For completion validation',
        what_list: ['Concept A'],
        concepts_status: { 0: 'done' },
        weak_points: [],
        current_concept_index: 0,
        recent_turns: [
          {
            role: 'assistant',
            kind: 'questions',
            content: ['Final question'],
          },
        ],
      });
      const messageRoute = '**/api/deep-learn/sessions/s-final/message';
      await page.route(messageRoute, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: sse([
            { type: 'assessment', is_correct: true, explanation: 'Correct' },
            {
              type: 'state_change',
              from: 'EVALUATING_TEST',
              to: 'GENERATING_NOTE',
            },
            { type: 'note_generating' },
            { type: 'state_change', from: 'GENERATING_NOTE', to: 'COMPLETED' },
            { type: 'note_ready', note_id: 'note-e2e' },
            { type: 'node_completed', node_id: 'n-e2e' },
            { type: 'done' },
          ]),
        }),
      );
      await page.route('**/api/deep-learn/notes/note-e2e', (route) =>
        route.fulfill({
          json: {
            id: 'note-e2e',
            node_id: 'n-e2e',
            session_id: 's-final',
            content: '# Completed',
            created_at: '2026-08-01T00:00:00Z',
          },
        }),
      );

      await page.goto('/deep-learn/p-e2e/n-e2e');
      await page
        .locator('main textarea')
        .fill('A complete and reasoned final answer.');
      await page.locator('main button:has(svg)').last().click();

      await expect(page).toHaveURL('/deep-learn/p-e2e/n-e2e/note/note-e2e');
      const heading = page.getByRole('heading', { name: 'Completed' });
      await expect(heading).toBeVisible();
    },
  );
});

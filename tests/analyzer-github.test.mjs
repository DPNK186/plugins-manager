import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  classifyCompatibility,
  classifyFunctionGroup,
  classifyPublisherTier,
  matchGoalToItems,
  recommendSkillsForProject,
} from '../src/server/analyzer.mjs';
import {
  detectGithubRepo,
  GithubMetaService,
  LinkedReposStore,
  parseGithubUrl,
} from '../src/server/github-meta.mjs';

test('classifyCompatibility labels Native Antigravity, Universal, and Ported items deterministically', () => {
  assert.equal(
    classifyCompatibility({ hasSidecars: true, hasHooks: false, hasMcp: false }, 'plugin').id,
    'native'
  );
  assert.equal(
    classifyCompatibility({ hasSkillMd: true, hasScripts: true, rawText: '---\nname: x\n---\nUse /browser' }, 'skill').id,
    'native'
  );
  assert.equal(
    classifyCompatibility({ hasSkillMd: true, hasScripts: false, rawText: '---\nname: u\ndescription: General guide\n---\n# Guide' }, 'skill').id,
    'universal'
  );
  assert.equal(
    classifyCompatibility({ hasSkillMd: true, rawText: '---\nname: p\n---\nImported from .claude-plugin CLAUDE.md' }, 'skill').id,
    'ported'
  );
});

test('detectGithubRepo extracts owner and repo from .git/config, plugin.json, or SKILL.md', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-gh-det-'));
  try {
    const dir1 = path.join(root, 'p1');
    await fs.mkdir(path.join(dir1, '.git'), { recursive: true });
    await fs.writeFile(
      path.join(dir1, '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:octocat/hello-world.git\n'
    );
    const repo1 = await detectGithubRepo(dir1);
    assert.equal(repo1.owner, 'octocat');
    assert.equal(repo1.repo, 'hello-world');
    assert.equal(repo1.repoUrl, 'https://github.com/octocat/hello-world');

    const dir2 = path.join(root, 'p2');
    await fs.mkdir(dir2, { recursive: true });
    await fs.writeFile(
      path.join(dir2, 'plugin.json'),
      JSON.stringify({ name: 'p2', repository: 'https://github.com/google/antigravity-demo' })
    );
    const repo2 = await detectGithubRepo(dir2);
    assert.equal(repo2.owner, 'google');
    assert.equal(repo2.repo, 'antigravity-demo');

    const dir3 = path.join(root, 'local-only');
    await fs.mkdir(dir3, { recursive: true });
    assert.equal(await detectGithubRepo(dir3), null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('GithubMetaService caches for 24h and respects x-ratelimit-remaining', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-gh-svc-'));
  try {
    const cacheFile = path.join(root, 'github-cache.json');
    let fetchCalls = 0;

    const mockFetch = async () => {
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'x-ratelimit-remaining': '58' }),
        json: async () => ({ stargazers_count: 420, owner: { login: 'octocat' } }),
      };
    };

    const svc = new GithubMetaService(cacheFile, { fetchImpl: mockFetch });
    const first = await svc.refreshRepos([{ owner: 'octocat', repo: 'hello-world' }]);
    assert.equal(fetchCalls, 1);
    assert.equal(first.rateLimited, false);
    assert.equal(first.cache['octocat/hello-world'].stars, 420);

    // Second call within 24h uses cache without hitting fetch
    await svc.refreshRepos([{ owner: 'octocat', repo: 'hello-world' }]);
    assert.equal(fetchCalls, 1);

    // Rate-limit test stops cleanly without crashing
    const svcLimited = new GithubMetaService(path.join(root, 'cache2.json'), {
      fetchImpl: async () => ({
        ok: false,
        status: 403,
        headers: new Headers({ 'x-ratelimit-remaining': '0' }),
        json: async () => ({}),
      }),
    });
    const limitedRes = await svcLimited.refreshRepos([{ owner: 'a', repo: 'b' }]);
    assert.equal(limitedRes.rateLimited, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('classifyFunctionGroup categorizes items deterministically by keywords and tags', () => {
  assert.equal(
    classifyFunctionGroup({ name: 'design-studio', description: 'Tailwind UI layout & accessibility' }).id,
    'ui-design'
  );
  assert.equal(
    classifyFunctionGroup({ name: 'n8n-helper', description: 'Automate webhooks and cron workflows' }).id,
    'automation'
  );
  assert.equal(
    classifyFunctionGroup({ name: 'tdd-guard', description: 'Run unit tests and systematic debugging' }).id,
    'debugging'
  );
  assert.equal(
    classifyFunctionGroup({ name: 'seo-audit', description: 'Market research and search ranking' }).id,
    'research'
  );
  assert.equal(
    classifyFunctionGroup({ name: 'agy-bookmarks', description: 'Pin messages for productivity and focus' }).id,
    'productivity'
  );
  assert.equal(
    classifyFunctionGroup({ name: 'ts-expert', description: 'TypeScript backend API and SQL patterns' }).id,
    'coding'
  );
});

test('classifyPublisherTier tags Official, Popular Community, 3rd-Party, and Local Custom', () => {
  assert.equal(
    classifyPublisherTier({
      installedFrom: { marketplace: 'antigravity-plugins-official' },
      github: null,
    }).id,
    'official'
  );
  assert.equal(
    classifyPublisherTier({ github: { owner: 'google-gemini', repo: 'gemini-skills', stars: 120 } }).id,
    'official'
  );
  assert.equal(
    classifyPublisherTier({ github: { owner: 'someone', repo: 'big-repo', stars: 850 } }).id,
    'popular'
  );
  assert.equal(
    classifyPublisherTier({ github: { owner: 'solo-dev', repo: 'tiny-helper', stars: 12 } }).id,
    'community'
  );
  assert.equal(classifyPublisherTier({ github: null }).id, 'local');
});

test('detectGithubRepo recovers URLs from project.json, README_EN.md, symlinked skills, lockfiles, and agentsReposDir stubs', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-gh-deep-'));
  try {
    const reposDir = path.join(root, '.agents-repos');
    await fs.mkdir(path.join(reposDir, 'caveman', '.git'), { recursive: true });
    await fs.mkdir(path.join(reposDir, 'caveman', 'skills', 'caveman'), { recursive: true });
    await fs.writeFile(
      path.join(reposDir, 'caveman', '.git', 'config'),
      '[remote "origin"]\n\turl = https://github.com/JuliusBrussee/caveman.git\n'
    );

    const wrapDir = path.join(root, 'plugins', 'caveman');
    await fs.mkdir(wrapDir, { recursive: true });
    await fs.symlink(path.join(reposDir, 'caveman', 'skills'), path.join(wrapDir, 'skills'), 'dir');
    const symRepo = await detectGithubRepo(wrapDir, { itemId: 'caveman', agentsReposDir: reposDir });
    assert.equal(symRepo?.owner, 'JuliusBrussee');
    assert.equal(symRepo?.repo, 'caveman');

    const stubDir = path.join(root, 'plugins', 'open-code-review');
    await fs.mkdir(stubDir, { recursive: true });
    await fs.mkdir(path.join(reposDir, 'open-code-review', '.git'), { recursive: true });
    await fs.writeFile(
      path.join(reposDir, 'open-code-review', '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:demo-org/open-code-review.git\n'
    );
    const stubRepo = await detectGithubRepo(stubDir, { itemId: 'open-code-review', agentsReposDir: reposDir });
    assert.equal(stubRepo?.owner, 'demo-org');
    assert.equal(stubRepo?.repo, 'open-code-review');

    const projJsonDir = path.join(root, 'plugins', 'agy-powertools');
    await fs.mkdir(projJsonDir, { recursive: true });
    await fs.writeFile(
      path.join(projJsonDir, 'project.json'),
      JSON.stringify({ name: 'Agy Powertools', githubUrl: 'https://github.com/WhiteBr1ck/agy-powertools' })
    );
    const pjRepo = await detectGithubRepo(projJsonDir);
    assert.equal(pjRepo?.owner, 'WhiteBr1ck');
    assert.equal(pjRepo?.repo, 'agy-powertools');

    const readmeDir = path.join(root, 'plugins', 'agy-bookmarks');
    await fs.mkdir(readmeDir, { recursive: true });
    await fs.writeFile(
      path.join(readmeDir, 'README_EN.md'),
      '# Agy Bookmarks\n\ngit clone https://github.com/LNPANDY/agy-bookmarks.git\n'
    );
    const rmRepo = await detectGithubRepo(readmeDir, { itemId: 'agy-bookmarks' });
    assert.equal(rmRepo?.owner, 'LNPANDY');
    assert.equal(rmRepo?.repo, 'agy-bookmarks');

    const lockDir = path.join(root, 'plugins', 'locked-skill');
    await fs.mkdir(lockDir, { recursive: true });
    await fs.writeFile(
      path.join(lockDir, 'skills-lock.json'),
      JSON.stringify({ skills: { 'locked-skill': { sourceUrl: 'https://github.com/octocat/locked-skill' } } })
    );
    const lockRepo = await detectGithubRepo(lockDir, { itemId: 'locked-skill' });
    assert.equal(lockRepo?.owner, 'octocat');
    assert.equal(lockRepo?.repo, 'locked-skill');

    // Trailing period in prose URL should be trimmed cleanly
    const periodDir = path.join(root, 'plugins', 'prose-dot');
    await fs.mkdir(periodDir, { recursive: true });
    await fs.writeFile(
      path.join(periodDir, 'README.md'),
      'See https://github.com/octocat/clean-name. More text.'
    );
    const periodRepo = await detectGithubRepo(periodDir, { itemId: 'prose-dot' });
    assert.equal(periodRepo?.repo, 'clean-name');

    // Non-symlinked plugins/<id>/skills must NOT inherit parent plugins/.git/config
    const parentGitRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-parent-git-'));
    try {
      await fs.mkdir(path.join(parentGitRoot, '.git'), { recursive: true });
      await fs.writeFile(
        path.join(parentGitRoot, '.git', 'config'),
        '[remote "origin"]\n\turl = https://github.com/leaked/parent-repo.git\n'
      );
      const nestedPlugin = path.join(parentGitRoot, 'my-local-plugin');
      await fs.mkdir(path.join(nestedPlugin, 'skills', 's1'), { recursive: true });
      const isolated = await detectGithubRepo(nestedPlugin, { itemId: 'my-local-plugin' });
      assert.equal(isolated, null);
    } finally {
      await fs.rm(parentGitRoot, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('LinkedReposStore validates, persists, and removes manually linked GitHub repos', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-linked-'));
  try {
    const store = new LinkedReposStore(path.join(root, 'linked-repos.json'));
    assert.deepEqual(await store.getAll(), {});
    assert.equal(parseGithubUrl('octocat/demo', { allowShorthand: true })?.repoUrl, 'https://github.com/octocat/demo');

    const saved = await store.set('plugin:custom-pack', 'octocat/demo');
    assert.equal(saved.owner, 'octocat');
    assert.equal(saved.repo, 'demo');
    assert.equal(saved.source, 'manual');

    const all = await store.getAll();
    assert.equal(all['plugin:custom-pack'].repoUrl, 'https://github.com/octocat/demo');

    await assert.rejects(() => store.set('plugin:bad', 'not-a-repo'), /valid GitHub/i);
    await store.remove('plugin:custom-pack');
    assert.deepEqual(await store.getAll(), {});
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('recommendSkillsForProject handpicks individual sub-skills inside mega-bundles (>=5 skills)', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-subskill-rec-'));
  try {
    await fs.writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0' }, devDependencies: { playwright: '^1.50.0' } })
    );
    await fs.writeFile(path.join(root, 'GEMINI.md'), '# Frontend App\nUse React UI tests.');

    const scanResult = {
      plugins: [
        {
          id: 'mega-suite',
          name: 'Mega Suite',
          enabled: true,
          scope: 'global',
          description: 'Giant all-in-one bundle',
          skills: [
            { id: 'react-ui', name: 'React UI Builder', description: 'React Tailwind UI layouts', excludedInProject: false },
            { id: 'pw-e2e', name: 'Playwright E2E', description: 'Run Playwright testing and debugging', excludedInProject: true },
            { id: 'seo-blog', name: 'SEO Blog Writer', description: 'Google Ads copywriting and SEO', excludedInProject: false },
            { id: 'shopify-sync', name: 'Shopify Sync', description: 'Shopify e-commerce webhooks', excludedInProject: false },
            { id: 'podcast-notes', name: 'Podcast Notes', description: 'Newsletter and podcast drafts', excludedInProject: false },
          ],
        },
      ],
      globalSkills: [],
      projectSkills: [],
    };

    const rec = await recommendSkillsForProject({ projectDir: root, scanResult });
    assert.equal(rec.fits.some((f) => f.kind === 'plugin' && f.id === 'mega-suite'), false);
    assert.ok(rec.fits.some((f) => f.kind === 'plugin-skill' && f.pluginId === 'mega-suite' && f.skillId === 'react-ui'));
    assert.ok(rec.fits.some((f) => f.kind === 'plugin-skill' && f.pluginId === 'mega-suite' && f.skillId === 'pw-e2e'));
    assert.equal(rec.fits.some((f) => f.skillId === 'seo-blog'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('matchGoalToItems ranks capability matches across sub-skills/skills and provides Ask AI fallback', () => {
  const scanResult = {
    plugins: [
      {
        id: 'design-studio',
        name: 'Design Studio',
        enabled: true,
        scope: 'global',
        description: 'Visual UI & accessibility kit',
        skills: [
          { id: 'ui-a11y', name: 'UI Accessibility Audit', description: 'Fix WCAG contrast and ARIA accessibility issues', excludedInProject: false },
          { id: 'scroll-fx', name: 'Scroll Experience', description: 'Parallax scroll storytelling', excludedInProject: false },
          { id: 'mobile-ui', name: 'Mobile Design', description: 'iOS and Android touch layouts', excludedInProject: false },
          { id: 'copy-edit', name: 'Copy Editing', description: 'Marketing conversion copy', excludedInProject: false },
          { id: 'canvas-art', name: 'Canvas Design', description: 'Generative posters', excludedInProject: false },
        ],
      },
    ],
    globalSkills: [
      {
        id: 'n8n-flow',
        name: 'n8n Workflow Helper',
        enabled: false,
        scope: 'global',
        description: 'Automate webhooks and n8n nodes cleanly',
      },
    ],
    projectSkills: [],
  };

  const a11yGoal = matchGoalToItems({ goalText: 'improve accessibility and contrast', scanResult });
  assert.equal(a11yGoal.strength, 'strong');
  assert.equal(a11yGoal.matches[0].kind, 'plugin-skill');
  assert.equal(a11yGoal.matches[0].skillId, 'ui-a11y');

  const n8nGoal = matchGoalToItems({ goalText: 'build an n8n webhook automation', scanResult });
  assert.equal(n8nGoal.strength, 'strong');
  assert.equal(n8nGoal.matches[0].id, 'n8n-flow');

  const missGoal = matchGoalToItems({ goalText: 'quantum astrophysics simulator', scanResult });
  assert.equal(missGoal.strength, 'empty');
  assert.equal(missGoal.matches.length, 0);
  assert.match(missGoal.askAiFallbackPrompt, /quantum astrophysics simulator/);
  assert.match(missGoal.askAiFallbackPrompt, /Design Studio/);
});

test('recommendSkillsForProject classifies non-coding Career workspace without coding defaults', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-career-domain-'));
  try {
    const careerDir = path.join(root, 'career-job-search');
    await fs.mkdir(careerDir, { recursive: true });
    await fs.writeFile(path.join(careerDir, 'resume-2026.pdf'), 'fake pdf');
    await fs.writeFile(path.join(careerDir, 'cover-letter.md'), '# Cover Letter\nTarget role.');
    await fs.writeFile(path.join(careerDir, 'interview-notes.txt'), 'Salary and recruiter notes');

    const scanResult = {
      plugins: [
        {
          id: 'superpowers',
          name: 'Superpowers',
          enabled: true,
          scope: 'global',
          description: 'Software engineering TDD, debugging, and code review workflows',
          skills: [{ id: 'tdd', name: 'test-driven-development', description: 'Write unit tests before code' }],
        },
        {
          id: 'open-code-review',
          name: 'Open Code Review',
          enabled: true,
          scope: 'global',
          description: 'Review code diffs and pull requests',
          skills: [],
        },
      ],
      globalSkills: [],
      projectSkills: [],
    };

    const rec = await recommendSkillsForProject({ projectDir: careerDir, scanResult });
    assert.equal(rec.projectType, 'career');
    assert.equal(rec.detectedProjectType, 'career');
    assert.equal(rec.fits.length, 0);
    assert.match(rec.emptyFitsMessage, /Career/i);
    assert.ok(rec.unrelated.some((u) => u.id === 'superpowers'));
    assert.ok(rec.unrelated.some((u) => u.id === 'open-code-review'));

    // Manual override to coding switches recommendations cleanly
    const forcedCoding = await recommendSkillsForProject({ projectDir: careerDir, scanResult, projectType: 'coding' });
    assert.equal(forcedCoding.projectType, 'coding');
    assert.equal(forcedCoding.isTypeOverridden, true);
    assert.ok(forcedCoding.fits.length > 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

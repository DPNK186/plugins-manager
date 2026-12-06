import test from 'node:test';
import assert from 'node:assert/strict';
import { openDocsDrawer, renderSafeMarkdown } from '../src/web/components/docs-drawer.js';

function createStubEl(id = '', classes = []) {
  const classSet = new Set(classes);
  const listeners = new Map();
  return {
    id,
    classList: {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      contains: (name) => classSet.has(name),
    },
    setAttribute() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    trigger(type, event = {}) {
      for (const fn of listeners.get(type) || []) {
        fn({ target: this, currentTarget: this, ...event });
      }
    },
  };
}

test('renderSafeMarkdown strips frontmatter, escapes XSS, renders safe https links, lists, headings, and code', () => {
  const md = `---
name: safe-skill
description: Should be stripped
---
# Main Title

## Sub Heading

### Section Three

Intro with **bold** and \`inline <b>code</b>\` and <script>alert(1)</script> plus <img src=x onerror=alert(1)> and " onclick="x().

- First bullet with [Safe Docs](https://example.com/docs)
* Second bullet with [Bad JS](javascript:alert(1)) and [Bad Data](data:text/html,hi) and [Plain HTTP](http://insecure.test)

1. Ordered one
2. Ordered two

\`\`\`js
const html = "<script>not executed</script>";
// **not bold**
\`\`\`
`;

  const html = renderSafeMarkdown(md);
  assert.equal(html.includes('Should be stripped'), false);
  assert.equal(html.includes('<script>'), false);
  assert.doesNotMatch(html, /<img\b/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(html.includes('href="javascript:'), false);
  assert.equal(html.includes('href="data:'), false);
  assert.equal(html.includes('href="http://'), false);
  assert.match(html, /<h1>Main Title<\/h1>/);
  assert.match(html, /<h2>Sub Heading<\/h2>/);
  assert.match(html, /<h3>Section Three<\/h3>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>inline &lt;b&gt;code&lt;\/b&gt;<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer">Safe Docs<\/a>/);
  assert.match(html, /Bad JS/);
  assert.match(html, /<ul><li>First bullet/);
  assert.match(html, /<ol><li>Ordered one<\/li><li>Ordered two<\/li><\/ol>/);
  assert.match(html, /<pre class="docs-code-block"><code[^>]*>const html = &quot;&lt;script&gt;not executed&lt;\/script&gt;&quot;;/);
  assert.equal(html.includes('<strong>not bold</strong>'), false);
});

test('openDocsDrawer loads /api/readme, renders Markdown HTML, and wires Close, Copy Path, and Walkthrough', async () => {
  const closeBtn = createStubEl('docsCloseBtn');
  const copyBtn = createStubEl('docsCopyPathBtn');
  const walkthroughBtn = createStubEl('docsOpenWalkthroughBtn');
  const drawerEl = createStubEl('docsDrawer', ['slideover-backdrop', 'hidden']);
  let html = '';
  Object.defineProperty(drawerEl, 'innerHTML', {
    get: () => html,
    set: (val) => {
      html = String(val);
    },
  });
  drawerEl.querySelector = (sel) => {
    if (sel === '#docsCloseBtn') return closeBtn;
    if (sel === '#docsCopyPathBtn') return copyBtn;
    if (sel === '#docsOpenWalkthroughBtn') return walkthroughBtn;
    return null;
  };

  const toasts = [];
  let walkthroughCalled = 0;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(url, /^\/api\/readme\?/);
    return {
      ok: true,
      json: async () => ({
        path: '/proj/.agents/skills/demo/SKILL.md',
        name: 'SKILL.md',
        content: '# Demo Skill\n\nHelps with **clean** tests.',
      }),
    };
  };

  try {
    await openDocsDrawer({
      drawerEl,
      docPath: '/proj/.agents/skills/demo/SKILL.md',
      title: 'Demo Skill',
      githubUrl: 'https://github.com/octocat/demo',
      projectDir: '/proj',
      onOpenWalkthrough: () => {
        walkthroughCalled += 1;
      },
      onToast: (msg) => toasts.push(msg),
    });

    assert.equal(drawerEl.classList.contains('hidden'), false);
    assert.match(drawerEl.innerHTML, /<h1>Demo Skill<\/h1>/);
    assert.match(drawerEl.innerHTML, /<strong>clean<\/strong>/);
    assert.match(drawerEl.innerHTML, /docsOpenWalkthroughBtn/);

    walkthroughBtn.trigger('click');
    assert.equal(walkthroughCalled, 1);
    assert.equal(drawerEl.classList.contains('hidden'), true);

    await openDocsDrawer({
      drawerEl,
      docPath: '/proj/.agents/skills/demo/SKILL.md',
      title: 'Demo Skill',
      projectDir: '/proj',
      onToast: (msg) => toasts.push(msg),
    });
    assert.equal(drawerEl.classList.contains('hidden'), false);
    closeBtn.trigger('click');
    assert.equal(drawerEl.classList.contains('hidden'), true);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

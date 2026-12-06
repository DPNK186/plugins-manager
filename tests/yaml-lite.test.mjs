import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../src/server/yaml-lite.mjs';

test('parses single-line YAML frontmatter keys and body', () => {
  const md = `---
name: my-skill
trigger: always_on
description: Helps with testing
---

# My Skill
Hello world`;

  const parsed = parseFrontmatter(md);
  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.frontmatter.name, 'my-skill');
  assert.equal(parsed.frontmatter.trigger, 'always_on');
  assert.equal(parsed.frontmatter.description, 'Helps with testing');
  assert.match(parsed.body, /^# My Skill/);
});

test('parses folded multiline YAML description (>-)', () => {
  const md = `---
name: folded-skill
description: >-
  Line one of description
  and line two.
---
Body text`;

  const parsed = parseFrontmatter(md);
  assert.equal(parsed.frontmatter.name, 'folded-skill');
  assert.equal(parsed.frontmatter.description, 'Line one of description and line two.');
});

test('handles markdown without frontmatter cleanly', () => {
  const md = `# Plain Project Rules\nNo frontmatter here.`;
  const parsed = parseFrontmatter(md);
  assert.equal(parsed.hasFrontmatter, false);
  assert.deepEqual(parsed.frontmatter, {});
  assert.equal(parsed.body, md);
});

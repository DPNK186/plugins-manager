import { copyTextSafely, openPromptPopover } from './skill-drawer.js';
import { tb } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const ACADEMY_SECTIONS = [
  { id: 'level1', label: 'Level 1: Foundations' },
  { id: 'level2', label: 'Level 2: Skills & Safety' },
  { id: 'level3', label: 'Level 3: Pro Strategy' },
  { id: 'powerups', label: 'Prompt Power-Ups' },
  { id: 'commands', label: 'Commands Cheat Sheet' },
  { id: 'languages', label: 'Language Picker' },
];

export const TOOL_COMPARISON_ROWS = [
  {
    name: 'Platform Built-Ins',
    badge: 'Always Included',
    what: 'Core abilities built straight into Antigravity—reading files, searching code, running terminal commands, and planning with /plan.',
    howItLoads: 'Already inside the app with zero extra setup or extra configuration files.',
    whenToHave: 'Use built-ins first for everyday file edits, searches, and planning.',
    whenNotToHave: 'Do not install extra skills or MCP tools that just duplicate built-in features.',
  },
  {
    name: 'Skills (SKILL.md)',
    badge: 'Lightweight',
    what: 'A single recipe folder containing plain-English step-by-step instructions for a specific repeatable job.',
    howItLoads: 'Uses progressive disclosure: Antigravity only keeps a tiny name and description summary at first, then loads full steps on demand.',
    whenToHave: 'Keep skills for workflows you actually repeat, especially 1st-party skills for tools you use.',
    whenNotToHave: 'Skip one-off experiments or skills for languages and frameworks your project does not use.',
  },
  {
    name: 'Plugins (plugin.json)',
    badge: 'Toolbox Bundle',
    what: 'A packaged bundle combining related Skills, custom slash commands, rules, or visual Side Panel tabs.',
    howItLoads: 'Loads bundle metadata and commands; individual skills activate on demand unless disabled per project.',
    whenToHave: 'Keep cohesive toolboxes whose features you actively use across multiple tasks.',
    whenNotToHave: 'Avoid giant all-in-one mega-packs where you only need one or two pieces.',
  },
  {
    name: 'MCP Servers',
    badge: 'External Bridge',
    what: 'A live connector linking Antigravity to external tools, databases, browsers, or another local AI client.',
    howItLoads: 'Uses always-loaded tool schemas—each connected tool definition reserves context tokens on every single chat turn.',
    whenToHave: 'Connect an MCP server when you truly need live external actions or local cross-tool bridges.',
    whenNotToHave: 'Turn off idle MCP servers when reading plain local files or running simple CLI commands.',
  },
];

export const MILESTONE_HANDOFF_PROMPT =
  'Before I start a fresh chat, please write a concise handoff checkpoint to progress.md (or our plan file): list completed steps, key decisions made so far, modified file paths, verified test results, and the exact next task to resume cleanly.';

export const TRAFFIC_LIGHT_GUIDE = {
  zones: [
    {
      badge: 'Green (<40%)',
      tone: 'badge-on',
      title: 'Crisp & Focused',
      detail: 'Plenty of desk space in the chat. Keep working through your milestone step by step.',
    },
    {
      badge: 'Yellow (40%–55% or Compacted 1x)',
      tone: 'badge-warn',
      title: 'Wrap Up & Prepare Handoff',
      detail: 'Finish your current small step, commit your working files, and plan a fresh chat before starting anything big.',
    },
    {
      badge: 'Red (55%+ or Compacted 2x)',
      tone: 'badge-danger',
      title: 'Start a Fresh Chat Now',
      detail: 'Past 55% or 2 compactions, older context fades and mistakes multiply. Copy the Handoff Prompt and rotate cleanly.',
    },
  ],
  metrics: [
    {
      label: 'Messages',
      detail: 'Every back-and-forth reply and command output adds to your active conversation history.',
    },
    {
      label: 'Cached context',
      detail: 'Reused prompt prefix that keeps turns fast and affordable until large file rewrites or mode switches reset it.',
    },
    {
      label: 'Compacted 1x / 2x',
      detail: 'Antigravity automatically summarized older messages to save room—1x is a yellow heads-up; 2x means it is time for a fresh chat.',
    },
    {
      label: 'Skills / Rules / Subagents / MCP',
      detail: 'Always-loaded rules and tools share your budgets, and spawning dozens of subagents burns weekly quota fast because each subagent opens its own full context window.',
    },
  ],
};

export const CLEAN_CHAT_PLAYBOOK = {
  title: 'Keep Every Chat Clean & Milestone Handoff Playbook',
  steps: [
    'Save your approved blueprint to a Markdown file (for example, docs/plans/my-plan.md) and track checkboxes in progress.md.',
    'Run 1 milestone per fresh chat using /goal @docs/plans/my-plan.md so each session stays lean and accurate.',
    'Mid-milestone handoffs: if a chat turns Yellow or Red mid-task, paste the 1-click Handoff Prompt below so Antigravity records your exact checkpoint before you open a fresh chat.',
  ],
  endSignals: [
    'The current milestone is verified and committed to Git.',
    'Context reaches Yellow (40%–55%) or Red (55%+), or you see Compacted 1x / Compacted 2x.',
    'You are switching to an unrelated feature or bug.',
  ],
};

export const TOS_POLICY_NOTE = {
  title: 'Dec 2026 Antigravity ToS Note (Plain-English Safety)',
  allowed:
    'Allowed: Running the official, unmodified agy -p CLI as a local subagent from tools like Claude Code or Codex on your own machine.',
  notAllowed:
    'Not Allowed: Routing traffic through third-party OAuth proxies, shared-credential relays, or unofficial account wrappers—these violate Terms of Service and risk account suspension.',
  tip: 'Keep things simple and compliant: use official Antigravity Desktop or the unmodified agy CLI directly.',
};

export const HANDOFF_COMPARISON = {
  checklist: [
    'Save a Git commit (or checkpoint) so working code is safely stored on disk.',
    'Write important decisions, completed steps, and next tasks into your plan file or GEMINI.md / AGENTS.md.',
    'If continuing briefly, run /compact to trim old chat chatter first.',
    'Open a fresh chat, name the old one clearly (for example, "v1.0 Build (Done)"), and point the new chat to your saved files using @ mentions like @GEMINI.md or @plan.md.',
  ],
  kept: [
    'All source code and edited files saved on your computer disk',
    'Your Git commit history and undo checkpoints',
    'GEMINI.md, AGENTS.md, CLAUDE.md, and .agents/rules/*.md house rules',
    'Installed Skills, Plugins, and your active/disabled settings',
  ],
  lost: [
    'Casual chat banter and side remarks from the old conversation',
    'Temporary ideas or verbal decisions you never wrote into a file',
    'Uncommitted assumptions that were only mentioned in chat replies',
  ],
};

export const BUILDER_STAGES = [
  {
    stage: 'Stage 1 — Meat Proxy (Save Weekly Quotas)',
    badge: 'Best Starter Habit',
    summary:
      'Use free or web-based AI chats (Gemini web app, ChatGPT, or Claude in your browser) as your architect to brainstorm requirements and draft clear plans, then paste small approved milestones into Antigravity to build.',
  },
  {
    stage: 'Stage 2 — Multi-Level Planning & Orchestrators',
    badge: 'Structured Quality',
    summary:
      'Once your project grows, combine /plan and /grill-me inside Antigravity, approve the plan, run /goal, and verify milestones with focused subagents or Orchestrator workflows backed by automated tests.',
  },
  {
    stage: 'Stage 3 — Cross-Platform Collaboration on One Machine',
    badge: 'Pro Local Workflow',
    summary:
      'Pair Claude Code (Opus) and Antigravity (Gemini 4) locally on the same project folder. Share clear instructions in AGENTS.md and CLAUDE.md, commit via Git between handoffs, and connect local MCP bridges like antigravity-mcp, antigravity-claude-mcp, or neohive once the required CLIs and desktop apps are installed.',
  },
];

export const ACADEMY_LEVELS = [
  {
    id: 'level1',
    badge: 'Level 1 • Beginner',
    title: 'Level 1 — Foundations, Everyday Safety & Setup Basics',
    subtitle: 'Learn how Antigravity thinks, how to keep projects organized, and how to avoid the most common beginner traps.',
    lessons: [
      {
        title: 'What Are AI Agents, Context & 20,000-Token Limits?',
        badge: 'Core Concept',
        summary:
          'Think of an AI agent as a helpful coworker sitting beside you: it can read project files, write edits, and run tests step by step. Its "context" is its active desk space—and Antigravity sets a 20,000-token limit for your customizations (Rules, Skills, Subagents, and MCP schemas) so your helper stays quick, focused, and accurate.',
        bullets: [
          'Skills (SKILL.md): Step-by-step recipe notes for specific tasks.',
          'Plugins (plugin.json): Bundled toolboxes containing multiple skills, commands, or panels.',
          'Rules (GEMINI.md & .agents/rules/): Everyday house boundaries like dark mode, safety checks, or plain-English answers.',
          'Global vs. This Project: Global applies everywhere; This Project keeps special tools scoped only to one folder.',
        ],
      },
      {
        title: 'Golden Workflow Rule: One Active Chat Per Project',
        badge: 'Avoid Overwrites',
        summary:
          'Never run two active chats on the same project folder at the same time. Two chats editing files side by side cause silent overwrites, broken builds, and local port fights (such as port 4318 already being in use).',
        bullets: [
          'Keep one active chat per project folder while editing code.',
          'When a milestone finishes, rename and archive the chat (for example: "v1.0 Build (Done)") using /rename.',
          'Start a fresh chat for the next milestone so old conversation clutter does not confuse the AI.',
        ],
      },
      {
        title: 'Core Building Blocks of a Coding Project',
        badge: 'Project Anatomy',
        summary:
          'Even if you are new to coding, knowing five everyday folder terms makes every Antigravity message easy to follow.',
        bullets: [
          'Git undo history: A project time machine. Saving a commit creates a safe snapshot you can restore anytime.',
          'Node.js vs. Python runtimes: Two popular engines that run apps on your PC (Node.js powers web apps and JavaScript/TypeScript tools; Python powers AI, data, and automation scripts).',
          'Package managers: Safe library installers—npm for Node.js, and pip or uv for Python.',
          '.gitignore: Tells Git which noisy downloaded folders (like node_modules/) or local logs not to upload.',
          '.env secrets: Holds private passwords and API keys on your computer only—never commit or share .env.',
        ],
      },
      {
        title: 'Project & Instance Security',
        badge: 'Safety First',
        summary:
          'Good habits separate your code boundaries from your operating system so experiments never damage personal files.',
        bullets: [
          'Project boundaries: Use .gitignore, .geminiignore (keeps noisy or sensitive files out of AI context), and Git checkpoints before big edits.',
          'Terminal Sandbox: Antigravity runs shell commands inside safety rules so commands stay scoped to approved folders.',
          'Auto vs. Turbo presets: Auto pauses to ask before risky commands; Turbo executes commands without pausing—keep Auto enabled until you completely trust a task.',
          'WSL / Docker isolation: When testing unfamiliar community tools, run them inside WSL or a Docker container instead of your main desktop environment.',
        ],
      },
      {
        title: 'What Happens If I Disable a Skill or Plugin Mid-Project?',
        badge: '100% Reversible',
        summary:
          'Turning off a skill or plugin mid-project is completely safe and non-destructive. Everything Antigravity already built in your project folder stays untouched.',
        bullets: [
          'Existing source code, rules, and Git history stay safely on disk.',
          'Disabling simply moves standalone items to _disabled/ (or updates config) and stops loading that guidance on upcoming turns or in a new chat.',
          'You immediately free up context tokens and can turn the item right back On whenever you want.',
        ],
      },
    ],
    includeTrafficLight: true,
    includeHandoff: true,
  },
  {
    id: 'level2',
    badge: 'Level 2 • Smart Setup',
    title: 'Level 2 — Building Blocks, Anti-Hoarding Philosophy & Safe Tool Vetting',
    subtitle: 'Know the difference between built-ins, skills, plugins, and MCPs—and keep your workspace lean and trustworthy.',
    includeComparisonTable: true,
    lessons: [
      {
        title: '"Start From Zero" Anti-Hoarding Philosophy',
        badge: 'Less Is Faster',
        summary:
          'Installing 30 random skills does not make Antigravity smarter—it crowds your 20,000-token customization budget and causes conflicting advice. Start every project from zero extra tools.',
        bullets: [
          'Begin with zero extra skills installed and rely on Antigravity built-ins first.',
          'Prefer 1st-party skills published by the makers of frameworks or tools you actually use.',
          'Grow skills organically: finish a real task once with Antigravity first, confirm it worked cleanly, then ask Antigravity to extract that proven win into your own personal SKILL.md.',
        ],
      },
      {
        title: 'From 0 to Skill & From 0 to Plugin (Step-by-Step)',
        badge: 'Create Your Own',
        summary:
          'Creating your own skill or plugin takes just plain Markdown or a small JSON manifest—no complex setup needed.',
        bullets: [
          'From 0 to Skill (SKILL.md): Create .agents/skills/my-skill/SKILL.md with YAML frontmatter (name and clear description), concise plain-English numbered steps (<200 lines), and a clear check for how to verify success.',
          'Test your new Skill: Click Refresh in Antigravity Manager, check its token size in the Dashboard tab, and run a matching request in chat.',
          'From 0 to Plugin (plugin.json): Bundle cohesive skills, slash commands, or rules in a folder with a plugin.json file (name, version, description, skills path). Avoid packing unrelated mega-bundles together.',
          'Configure & verify Plugin: Check Dashboard for duplicate command conflicts and verify you can pause individual sub-skills via .agents/skills.json.',
        ],
      },
      {
        title: 'Should You Let Antigravity Find & Install Skills/Plugins on Its Own?',
        badge: 'Vetting Checklist',
        summary:
          'Asking Antigravity to suggest tools can save time, but auto-installing without looking can pull in outdated forks, duplicate slash commands, or risky shell scripts. Always vet tools with this four-step check:',
        bullets: [
          '1. Check repo owner: Is it from an official organization or a known community maintainer?',
          '2. Check stars and recent commits: Look for healthy community trust and active maintenance rather than abandoned copies.',
          '3. Inspect scripts and hooks before running: Open scripts/, hooks, and plugin.json to verify nothing runs surprise network or delete commands.',
          '4. Check scope and purpose fit vs. bloat: Confirm it solves a clear gap you feel today without pushing you toward the 20,000-token ceiling.',
        ],
      },
    ],
  },
  {
    id: 'level3',
    badge: 'Level 3 • Pro Strategy',
    title: 'Level 3 — Languages, Quota Strategy & Cross-Platform Collaboration',
    subtitle: 'Get higher-quality plans, protect weekly model limits, pick the right language, and coordinate tools like a pro.',
    lessons: [
      {
        title: 'Model Selection & Weekly Quotas Guide',
        badge: 'Quota Smart',
        summary:
          'Picking the right thinking effort at the right step saves hours of rework and keeps your weekly usage healthy.',
        bullets: [
          'Never plan with Hydrogen on Low thinking: rushing planning skips edge cases and architectural clarity, causing avoidable bugs that burn far more quota to fix later.',
          'Plan carefully first, then execute cleanly: draft your blueprint in the Gemini web app ("meat proxy") or Neon on Medium/High thinking, review it, then execute milestones cleanly on Hydrogen High.',
          'Watch multi-subagent quota burn: heavy swarms (like Neon XHigh spawning parallel coding and review subagents) multiply token consumption across several agents at once and use weekly limits rapidly.',
          'Know your planning helpers & Conductor: /plan maps the route, /grill-me checks for weak spots, /learn explains concepts simply, /swarm runs parallel agents, and project-tracking plugins like Conductor keep specs and tasks saved on disk across sessions.',
        ],
      },
      {
        title: 'Trending Programming Languages Guide',
        badge: '5 Core Stacks',
        summary:
          'Every popular language has a sweet spot. Compare these five everyday choices in plain English, then use the interactive Language Picker below to get a tailored match.',
        bullets: [
          'Python: Clean, readable syntax—the top choice for AI workflows, automation scripts, data tools, and quick backends.',
          'JavaScript/TypeScript: Runs in every web browser and Node.js server—best for websites, dashboards, Antigravity Side Panel UIs, and full-stack apps (TypeScript adds type safety so AI catches bugs early).',
          'Rust: Fast and memory-safe without pauses—great for reliable CLI tools, high-speed servers, and system utilities (steeper learning curve).',
          'C++: Maximum speed and hardware control—ideal for 3D games, graphics engines, audio/video apps, and robotics.',
          'C: Minimal foundation language close to hardware—best for microcontrollers, embedded firmware, and tiny native libraries.',
        ],
        actionButton: { label: 'Open Interactive Language Picker →', targetSection: 'languages' },
      },
      {
        title: 'Server PC Workflows & Context Hygiene',
        badge: 'Stay Lean',
        summary:
          'When you run automations or long coding projects, keeping your workspace tidy keeps every AI turn crisp and reliable.',
        bullets: [
          'Server PC automations: Run persistent background builds, scheduled health checks, or local services on an always-on Server PC (or WSL/Docker service) instead of leaving cluttered laptop chats open.',
          'Archive finished plans and completed chats instead of letting old notes accumulate inside active context.',
          'Practice routine context hygiene: update .geminiignore for build folders, trim unused MCP servers, and check the Dashboard tab whenever your token bar approaches yellow.',
        ],
      },
    ],
    includeBuilderStages: true,
    includeTosNote: true,
  },
];

export const PROMPT_POWER_UPS = [
  {
    id: 'anti-xy',
    title: 'Anti-XY Problem Reality Check',
    badge: 'Planning',
    when: 'Use when you have a technical guess in mind, to make sure you solve the real goal the simplest way.',
    prompt:
      'Before we write any code or follow my first guess, please step back and check my real goal: [describe what you want to achieve]. Tell me in plain English if there is a simpler, safer way to solve the underlying problem before we build anything.',
  },
  {
    id: 'one-question',
    title: '1 Question + 2 Options Starter',
    badge: 'Clarity',
    when: 'Use whenever an AI asks too many confusing technical questions at once.',
    prompt:
      'I am still learning, so please guide me one step at a time. Ask me only ONE simple question right now, give me 2 clear options in everyday English, explain which option you recommend and why, and wait for my choice before moving on.',
  },
  {
    id: 'win-to-skill',
    title: 'Turn This Win Into a Skill',
    badge: 'Reuse',
    when: 'Use right after finishing a workflow cleanly so you grow a lean personal skill library organically.',
    prompt:
      'We just finished a workflow that worked really well! Please extract the proven steps into a clean, concise personal SKILL.md under .agents/skills/[skill-name]/SKILL.md with clear trigger words, plain-English steps, and a final verification check.',
  },
  {
    id: 'screenshot-ux',
    title: 'Screenshot UX Prompt',
    badge: 'UI Polish',
    when: 'Attach a screenshot of your page and paste this prompt to fix layout clutter and readability.',
    prompt:
      'I attached a screenshot of my app interface. Act as a beginner-friendly product designer: list the top 3 layout, contrast, or clutter issues in plain English, and suggest small, specific improvements that look great both in a narrow 380px Side Panel and on a wide desktop screen.',
  },
  {
    id: 'sdd-tdd-kickstart',
    title: 'Simple SDD/TDD Kickstart',
    badge: 'Quality',
    when: 'Start a feature with a quick AGENTS.md interview and a failing test before any coding begins.',
    prompt:
      'Let us build this feature carefully using spec-first and test-first steps. Interview me briefly (one plain-English question at a time) to clarify what success looks like, save those boundaries in AGENTS.md or our plan, write a failing test first, and only then write the smallest code to make it pass.',
  },
];

export const COMMAND_GROUPS = [
  {
    id: 'planning',
    title: '1. Planning (New Projects)',
    tip: 'Golden Tip: Stack /plan /grill-me first to catch edge cases early, and run /goal only after you review and approve the plan.',
  },
  {
    id: 'execution',
    title: '2. Execution (Big Tasks)',
    tip: 'Quota / Plan Tip: Multi-agent commands spend weekly quota faster than a single chat—save them for well-planned multi-file milestones.',
  },
  {
    id: 'automation',
    title: '3. Automation & Long Chats',
    tip: '/schedule vs. /automation: /schedule repeats inside one open chat, while /automation sets up persistent background tasks across sessions.',
  },
  {
    id: 'learning',
    title: '4. Learning & Visuals',
    tip: 'Use visual inspection and plain-English learning mode whenever you want to understand or verify UI work directly.',
  },
  {
    id: 'context',
    title: '5. Context & Customizations',
    tip: 'Keep your 20,000-token budget healthy by checking active rules, skills, plugins, and always-loaded MCP tools.',
  },
  {
    id: 'safety',
    title: '6. Safety, Undo & Official Docs',
    tip: 'Review diffs calmly, step back safely if an experiment misses the mark, and label finished chats clearly.',
  },
];

export const ANTIGRAVITY_COMMANDS = [
  {
    command: '/plan',
    group: 'planning',
    availability: 'CLI / App',
    what: 'Creates a clear, step-by-step written blueprint before changing any project files.',
    when: 'Run at the start of any new feature or fix so you agree on the plan first.',
    examplePrompt: '/plan Add a beginner-friendly export checklist button to the header',
  },
  {
    command: '/grill-me',
    group: 'planning',
    availability: 'CLI / App',
    what: 'Interviews you with focused questions to uncover hidden edge cases or unclear ideas.',
    when: 'Stack right after /plan before coding begins so surprises are caught early.',
    examplePrompt: '/plan /grill-me Pressure-test my project backup idea before we code',
  },
  {
    command: '/goal',
    group: 'planning',
    availability: 'CLI / App',
    what: 'Locks onto an approved plan as a clear target and works through steps until verified.',
    when: 'Run only after you have read and approved your /plan blueprint.',
    examplePrompt: '/goal Complete Milestone 1 from the approved plan and verify all tests pass',
  },
  {
    command: '/swarm',
    group: 'execution',
    availability: 'CLI / App',
    quotaTip: 'Quota / Plan Tip: High weekly quota usage—runs multiple parallel agents at once.',
    what: 'Dispatches multiple specialist subagents in parallel to tackle independent tasks faster.',
    when: 'Use on large multi-module builds after a solid approved plan is in place.',
    examplePrompt: '/swarm Build the independent API parser and unit tests in parallel',
  },
  {
    command: '/teamwork',
    group: 'execution',
    availability: 'CLI / App',
    quotaTip: 'Quota / Plan Tip: Multi-role quota usage—coordinates planner, builder, and reviewer passes.',
    what: 'Coordinates complementary agent roles (building, reviewing, checking) on one complex feature.',
    when: 'Use when careful cross-checking between roles matters for quality.',
    examplePrompt: '/teamwork Implement and review the safe rule validation workflow',
  },
  {
    command: '/boost',
    group: 'execution',
    availability: 'CLI / App',
    quotaTip: 'Quota / Plan Tip: Uses extra thinking compute—best reserved for tough problems.',
    what: 'Temporarily raises reasoning effort to untangle stubborn bugs or tricky architecture.',
    when: 'Use selectively when standard passes get stuck on a subtle issue.',
    examplePrompt: '/boost Find why the file watcher triggers duplicate scans on Windows',
  },
  {
    command: '/run-workflow',
    group: 'automation',
    availability: 'CLI / App',
    what: 'Executes a saved workflow recipe step-by-step in a repeatable order.',
    when: 'Use for recurring team checklists like pre-commit checks or release verification.',
    examplePrompt: '/run-workflow Run our pre-commit safety, syntax, and test checklist',
  },
  {
    command: '/schedule',
    group: 'automation',
    availability: 'App Only',
    what: 'Schedules a timed check or reminder inside your currently open chat session.',
    when: 'Use while waiting on a long build or test run inside the active chat.',
    examplePrompt: '/schedule Check every 2 minutes whether the full test suite finished',
  },
  {
    command: '/automation',
    group: 'automation',
    availability: 'App Only',
    what: 'Creates a persistent background automation that keeps running even after you close this chat.',
    when: 'Use for recurring daily/weekly maintenance or Server PC background jobs.',
    examplePrompt: '/automation Run a weekly workspace health summary every Monday at 9am',
  },
  {
    command: '/compact',
    group: 'automation',
    availability: 'CLI / App',
    what: 'Compresses long chat history into a concise summary so the model stays fast and focused.',
    when: 'Use in long sessions when replies slow down or context approaches capacity.',
    examplePrompt: '/compact Keep our current plan decisions, file paths, and failing tests',
  },
  {
    command: '/btw',
    group: 'automation',
    availability: 'CLI / App',
    what: 'Asks a quick side question without interrupting or cluttering your main task flow.',
    when: 'Use when you want a quick definition or sanity check mid-task.',
    examplePrompt: '/btw What does the _disabled folder do when I toggle a skill off?',
  },
  {
    command: '/browser',
    group: 'learning',
    availability: 'App Only',
    what: 'Opens Antigravity’s visual browser inspection tool to check real UI layout and interactions.',
    when: 'Use after any visual change to verify desktop (1200px) and Side Panel (400px) views.',
    examplePrompt: '/browser Check http://localhost:4318 in Dark and Light mode at 1200x800 and 400x800',
  },
  {
    command: '/generative_ui',
    group: 'learning',
    availability: 'App Only',
    what: 'Generates an interactive mini diagram, chart, or visual widget directly in the chat.',
    when: 'Use when seeing a live visual comparison helps more than reading long paragraphs.',
    examplePrompt: '/generative_ui Show an interactive diagram comparing Skills vs MCP loading',
  },
  {
    command: '/learn',
    group: 'learning',
    availability: 'CLI / App',
    what: 'Explains any piece of code, error, or concept in patient, plain-English lessons.',
    when: 'Use anytime code looks unfamiliar before you approve or ship changes.',
    examplePrompt: '/learn Explain how this project creates .bak backups before saving rules',
  },
  {
    command: '/context',
    group: 'context',
    availability: 'CLI / App',
    what: 'Displays a breakdown of what is currently occupying your chat context and customization limits.',
    when: 'Use to spot which rules, skills, or MCP servers are using the most token space.',
    examplePrompt: '/context Show how much space my rules, skills, and MCP servers use',
  },
  {
    command: '/agy-customizations',
    group: 'context',
    availability: 'App Only',
    what: 'Lists all active Antigravity rules, skills, plugins, and overrides loaded in this workspace.',
    when: 'Use to verify which project and global customizations Antigravity actually sees.',
    examplePrompt: '/agy-customizations Show all active rules and skills for this folder',
  },
  {
    command: '/skills',
    group: 'context',
    availability: 'CLI / App',
    what: 'Browses or invokes available SKILL.md recipes installed globally or inside this project.',
    when: 'Use to confirm a newly added skill shows up cleanly with a clear description.',
    examplePrompt: '/skills List all active skills and verify their summaries',
  },
  {
    command: '/plugin',
    group: 'context',
    availability: 'CLI / App',
    what: 'Inspects or manages installed plugin toolboxes from the chat or terminal CLI.',
    when: 'Use when checking plugin status, commands, or bundles quickly.',
    examplePrompt: '/plugin Show which plugins are currently enabled in this workspace',
  },
  {
    command: '/mcp',
    group: 'context',
    availability: 'CLI / App',
    what: 'Inspects connected MCP external servers and their always-loaded tool definitions.',
    when: 'Use to spot unused MCP servers that consume context tokens on every turn.',
    examplePrompt: '/mcp List connected MCP servers and how many tools each loads',
  },
  {
    command: '/permissions',
    group: 'context',
    availability: 'CLI / App',
    what: 'Shows and adjusts terminal sandbox rules and command approval levels (Auto vs. Turbo).',
    when: 'Use to verify Antigravity asks permission before running unfamiliar shell commands.',
    examplePrompt: '/permissions Review my current sandbox and command approval settings',
  },
  {
    command: '/antigravity-guide',
    group: 'safety',
    availability: 'CLI / App',
    what: 'Opens official built-in Antigravity documentation and workflow guidance.',
    when: 'Use when you want authoritative answers on Antigravity features or schemas.',
    examplePrompt: '/antigravity-guide How do rule trigger modes in .agents/rules/ work?',
  },
  {
    command: '/diff',
    group: 'safety',
    availability: 'CLI / App',
    what: 'Shows an exact line-by-line preview of what changed in your files.',
    when: 'Use to review edits calmly before making a Git commit.',
    examplePrompt: '/diff Summarize the exact file changes in plain English before I commit',
  },
  {
    command: '/artifact',
    group: 'safety',
    availability: 'App Only',
    what: 'Creates or opens durable Markdown artifacts (plans, checklists, summaries) outside chat chatter.',
    when: 'Use to save key state or handoff notes cleanly before switching chats.',
    examplePrompt: '/artifact Save a clean handoff summary of what we built and tested',
  },
  {
    command: '/fork',
    group: 'safety',
    availability: 'CLI / App',
    what: 'Branches the current chat into a separate copy so you can test an idea safely.',
    when: 'Use before trying a risky layout or refactor without losing your main thread.',
    examplePrompt: '/fork Try an alternative compact card layout while keeping our current thread',
  },
  {
    command: '/rewind',
    group: 'safety',
    availability: 'CLI / App',
    what: 'Rolls back chat state and recent workspace changes to an earlier safe checkpoint.',
    when: 'Use immediately if a series of edits went in the wrong direction.',
    examplePrompt: '/rewind Step back to our last working state before the stylesheet edit',
  },
  {
    command: '/rename',
    group: 'safety',
    availability: 'CLI / App',
    what: 'Gives the current conversation a clear milestone label before archiving.',
    when: 'Run whenever a milestone finishes (for example: "v1.1 Basics Academy (Done)").',
    examplePrompt: '/rename v1.1 Academy Guide (Done)',
  },
];

export const LANGUAGE_PICKER_OPTIONS = {
  goals: [
    { value: 'web', label: 'Websites, Dashboards & Interactive UIs' },
    { value: 'ai-data', label: 'AI Workflows, Automation Scripts & Data' },
    { value: 'cli-backend', label: 'Fast CLI Tools & Reliable Backend Servers' },
    { value: 'games-3d', label: '3D Games, Graphics & High-Speed Desktop Apps' },
    { value: 'embedded', label: 'Microcontrollers, Firmware & Tiny Hardware' },
  ],
  priorities: [
    { value: 'beginner-friendly', label: 'Easy to Read & Start Quickly' },
    { value: 'fast-shipping', label: 'Ship Features Fast with Huge Libraries' },
    { value: 'max-speed', label: 'Maximum Speed & Strict Safety' },
    { value: 'low-footprint', label: 'Tiny Memory Footprint Close to Hardware' },
  ],
  experiences: [
    { value: 'beginner', label: 'Brand New to Coding' },
    { value: 'some', label: 'Built a Few Small Scripts or Pages' },
    { value: 'experienced', label: 'Comfortable with Compilers & Memory' },
  ],
};

export const LANGUAGES_CATALOG = [
  {
    id: 'python',
    name: 'Python',
    tagline: 'Readable, beginner-friendly powerhouse for AI, data, and automation.',
    strengths: 'Fastest way to write automation scripts, AI/LLM pipelines, and clean backend APIs.',
    watchOut: 'Slower raw execution speed for 3D engines or tiny embedded chips.',
    starterTip: 'Install Python 3 + uv or pip, and use a virtual environment (.venv) per project.',
    goalScores: { web: 26, 'ai-data': 52, 'cli-backend': 32, 'games-3d': 14, embedded: 14 },
    priorityScores: { 'beginner-friendly': 26, 'fast-shipping': 22, 'max-speed': 0, 'low-footprint': 0 },
    experienceScores: { beginner: 16, some: 10, experienced: 8 },
    goalReasons: {
      'ai-data': 'Python dominates AI workflows, data tools, and everyday automation with gentle syntax.',
      web: 'Python works well for server APIs (FastAPI/Django), though browsers still need JavaScript/TypeScript.',
      'cli-backend': 'Great for readable CLI helpers and backend APIs when developer speed beats raw CPU speed.',
      'games-3d': 'Good for scripting prototypes, though C++ handles heavy 3D engines better.',
      embedded: 'MicroPython works on friendly hobby boards, while C leads ultra-tiny firmware.',
    },
  },
  {
    id: 'jsts',
    name: 'JavaScript/TypeScript',
    tagline: 'The universal language of web browsers, Node.js servers, and Antigravity UIs.',
    strengths: 'One stack for frontend + backend; TypeScript gives AI clear type hints to catch bugs early.',
    watchOut: 'Ecosystem has many framework choices—stick to simple defaults first.',
    starterTip: 'Start with Node.js + TypeScript (or plain ES modules like this Antigravity Manager!).',
    goalScores: { web: 50, 'ai-data': 24, 'cli-backend': 32, 'games-3d': 20, embedded: 6 },
    priorityScores: { 'beginner-friendly': 24, 'fast-shipping': 24, 'max-speed': 4, 'low-footprint': 2 },
    experienceScores: { beginner: 14, some: 12, experienced: 8 },
    goalReasons: {
      web: 'Every browser runs JavaScript/TypeScript natively, making it #1 for web apps, dashboards, and Side Panel UIs.',
      'ai-data': 'Handy for web AI interfaces and Node automation, though Python leads heavy data science.',
      'cli-backend': 'Node.js ships fast cross-platform CLIs and web APIs with npm.',
      'games-3d': 'Great for browser 2D/3D web experiences (WebGL/Three.js), while C++ leads desktop AAA engines.',
      embedded: 'Too heavy for bare-metal chips compared to C or Rust.',
    },
  },
  {
    id: 'rust',
    name: 'Rust',
    tagline: 'Blazing-fast performance with strict compile-time memory safety.',
    strengths: 'Zero garbage-collector pauses, single binary distribution, and rock-solid reliability.',
    watchOut: 'Strict compiler rules take patience when you are brand new to coding.',
    starterTip: 'Use cargo new to scaffold cleanly and let Antigravity explain compiler tips with /learn.',
    goalScores: { web: 16, 'ai-data': 14, 'cli-backend': 36, 'games-3d': 28, embedded: 40 },
    priorityScores: { 'beginner-friendly': 4, 'fast-shipping': 8, 'max-speed': 28, 'low-footprint': 24 },
    experienceScores: { beginner: -6, some: 6, experienced: 14 },
    goalReasons: {
      'cli-backend': 'Rust shines for ultra-fast, single-file CLIs and reliable servers that never crash from memory bugs.',
      embedded: 'Modern safe alternative to C for firmware and low-level tools.',
      'games-3d': 'Strong speed and safety for game tooling and modern engines.',
      'ai-data': 'Used under the hood for fast AI tooling, though Python is much quicker for everyday scripts.',
      web: 'Powers fast web backends and WebAssembly, though JavaScript/TypeScript is faster for UI work.',
    },
  },
  {
    id: 'cpp',
    name: 'C++',
    tagline: 'Industry standard for 3D games, graphics engines, and real-time performance.',
    strengths: 'Direct hardware and GPU access with decades of mature game/desktop libraries.',
    watchOut: 'Manual memory management and build configs can trip up beginners.',
    starterTip: 'Pair C++ with CMake and compile after every small step so errors stay tiny.',
    goalScores: { web: 8, 'ai-data': 16, 'cli-backend': 20, 'games-3d': 52, embedded: 30 },
    priorityScores: { 'beginner-friendly': -4, 'fast-shipping': 2, 'max-speed': 26, 'low-footprint': 18 },
    experienceScores: { beginner: -10, some: 2, experienced: 12 },
    goalReasons: {
      'games-3d': 'C++ powers Unreal Engine and high-frame-rate 3D desktop apps where every millisecond counts.',
      embedded: 'Widely used on capable microcontrollers and robotics hardware.',
      'cli-backend': 'Fast native binaries, though Rust offers safer defaults for new projects.',
      'ai-data': 'Runs core math kernels underneath Python libraries, but slower to prototype in directly.',
      web: 'Rarely needed directly for everyday websites compared to JavaScript/TypeScript.',
    },
  },
  {
    id: 'c',
    name: 'C',
    tagline: 'Minimal, close-to-metal language powering firmware and tiny hardware.',
    strengths: 'Tiny binary size, predictable memory layout, and universal compiler support.',
    watchOut: 'No built-in safety net—small pointer mistakes can crash hardware.',
    starterTip: 'Keep functions tiny, enable strict compiler warnings (-Wall -Wextra), and test often.',
    goalScores: { web: 5, 'ai-data': 8, 'cli-backend': 14, 'games-3d': 18, embedded: 50 },
    priorityScores: { 'beginner-friendly': -4, 'fast-shipping': 0, 'max-speed': 22, 'low-footprint': 28 },
    experienceScores: { beginner: -10, some: 2, experienced: 10 },
    goalReasons: {
      embedded: 'C fits comfortably on tiny microcontrollers and embedded boards with tight RAM and flash limits.',
      'games-3d': 'Great for low-level engine cores, though C++ offers richer 3D game abstractions.',
      'cli-backend': 'Very lean binaries, though Python, TypeScript, or Rust are safer and faster to build with.',
      'ai-data': 'Not practical for day-to-day AI scripting compared to Python.',
      web: 'Not built for browser UIs or rapid web apps.',
    },
  },
];

function optionLabel(list, value, kind = '') {
  const fallback = list.find((o) => o.value === value)?.label || value;
  return kind ? tb(`basics.langPicker.${kind}.${value}`, fallback) : fallback;
}

/**
 * Deterministically ranks Python, JavaScript/TypeScript, Rust, C++, and C from offline choices.
 */
export function pickRecommendedLanguages({
  goal = 'web',
  priority = 'beginner-friendly',
  experience = 'beginner',
} = {}) {
  const safeGoal = LANGUAGE_PICKER_OPTIONS.goals.some((g) => g.value === goal) ? goal : 'web';
  const safePriority = LANGUAGE_PICKER_OPTIONS.priorities.some((p) => p.value === priority) ? priority : 'beginner-friendly';
  const safeExperience = LANGUAGE_PICKER_OPTIONS.experiences.some((e) => e.value === experience) ? experience : 'beginner';

  const ranked = LANGUAGES_CATALOG.map((lang) => {
    const score =
      (lang.goalScores[safeGoal] ?? 0) +
      (lang.priorityScores[safePriority] ?? 0) +
      (lang.experienceScores[safeExperience] ?? 0);

    const expNote =
      safeExperience === 'beginner' && (lang.experienceScores.beginner ?? 0) < 0
        ? tb('basics.langPicker.expNoteSteep', ' Note: expect a steeper learning curve if you are brand new to coding.')
        : safeExperience === 'experienced' && (lang.experienceScores.experienced ?? 0) >= 12
          ? tb('basics.langPicker.expNoteExperienced', ' Your comfort with compilers and memory makes this stack shine.')
          : '';

    const locTagline = tb(`basics.langPicker.lang.${lang.id}.tagline`, lang.tagline);
    const locGoalReason = tb(
      `basics.langPicker.lang.${lang.id}.reason.${safeGoal}`,
      lang.goalReasons[safeGoal] || lang.tagline
    );

    return {
      id: lang.id,
      name: lang.name,
      score,
      tagline: locTagline,
      strengths: tb(`basics.langPicker.lang.${lang.id}.strengths`, lang.strengths),
      watchOut: tb(`basics.langPicker.lang.${lang.id}.watchOut`, lang.watchOut),
      starterTip: tb(`basics.langPicker.lang.${lang.id}.starterTip`, lang.starterTip),
      reason: `${locGoalReason}${expNote}`,
    };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  return ranked.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    isTopPick: idx === 0,
    rankLabel:
      idx === 0
        ? tb('basics.langPicker.rankBest', 'Best Fit')
        : idx === 1
          ? tb('basics.langPicker.rankRunner', 'Strong Runner-Up')
          : tb('basics.langPicker.rankOption', 'Option #{rank}', { rank: idx + 1 }),
  }));
}

/**
 * Builds a novice-friendly zero-API prompt to ask an external AI about the recommended language stack.
 */
export function buildLanguageAskAiPrompt({
  goal = 'web',
  priority = 'beginner-friendly',
  experience = 'beginner',
  topMatch = null,
  ranked = null,
} = {}) {
  const results = Array.isArray(ranked) && ranked.length > 0 ? ranked : pickRecommendedLanguages({ goal, priority, experience });
  const winner = topMatch || results[0];
  const runnerUp = results[1];
  const goalLabel = optionLabel(LANGUAGE_PICKER_OPTIONS.goals, goal, 'goal');
  const priorityLabel = optionLabel(LANGUAGE_PICKER_OPTIONS.priorities, priority, 'priority');
  const experienceLabel = optionLabel(LANGUAGE_PICKER_OPTIONS.experiences, experience, 'experience');
  const runnerUpText = runnerUp
    ? tb('basics.langPicker.askAiRunnerUp', ' (runner-up: {name})', { name: runnerUp.name })
    : '';
  const altName = runnerUp ? runnerUp.name : tb('basics.langPicker.askAiAltDefault', 'an alternative');

  const fallbackPrompt = [
    'I am using Google Antigravity and deciding which programming language to pick for my project.',
    '',
    `My project goal: ${goalLabel}`,
    `My top priority: ${priorityLabel}`,
    `My coding experience: ${experienceLabel}`,
    `Offline recommendation: #1 ${winner.name}${runnerUpText}.`,
    '',
    'Please explain in simple, plain English:',
    `1. Why ${winner.name} fits this project well (and when ${altName} might be better).`,
    '2. The simplest beginner-friendly starter folder setup and tools to install first.',
    '3. What to put in GEMINI.md or .gitignore so Antigravity stays fast and clean.',
  ].join('\n');

  return tb('basics.langPicker.askAiPrompt', fallbackPrompt, {
    goalLabel,
    priorityLabel,
    experienceLabel,
    winnerName: winner.name,
    runnerUpText,
    altName,
  });
}

function renderLessonCard(lesson, levelId, lessonIdx) {
  const prefix = `basics.level.${levelId}.lesson${lessonIdx}`;
  const title = tb(`${prefix}.title`, lesson.title);
  const badge = tb(`${prefix}.badge`, lesson.badge);
  const summary = tb(`${prefix}.summary`, lesson.summary);
  const actionLabel = lesson.actionButton ? tb(`${prefix}.actionLabel`, lesson.actionButton.label) : '';
  return `
    <article class="item-card academy-lesson-card">
      <div class="item-top">
        <div class="item-title">${escapeHtml(title)}</div>
        <span class="badge badge-accent">${escapeHtml(badge)}</span>
      </div>
      <p class="item-desc">${escapeHtml(summary)}</p>
      ${
        Array.isArray(lesson.bullets) && lesson.bullets.length > 0
          ? `<ul class="academy-list">${lesson.bullets
              .map((b, bIdx) => `<li>${escapeHtml(tb(`${prefix}.bullet${bIdx}`, b))}</li>`)
              .join('')}</ul>`
          : ''
      }
      ${
        lesson.actionButton
          ? `<div class="card-footer">
               <button class="secondary-btn academy-jump-btn" type="button" data-jump-section="${escapeHtml(lesson.actionButton.targetSection)}">
                 ${escapeHtml(actionLabel)}
               </button>
             </div>`
          : ''
      }
    </article>
  `;
}

function renderTrafficLightGuideCard() {
  return `
    <article class="card academy-subcard">
      <div class="section-header">
        <div>
          <h3>${escapeHtml(tb('basics.traffic.title', 'Traffic-Light Context Guide'))}</h3>
          <p class="helper-text">${escapeHtml(tb('basics.traffic.subtitle', 'Watch these simple signals so your chat stays fast, accurate, and gentle on weekly quota.'))}</p>
        </div>
        <span class="badge badge-accent">${escapeHtml(tb('basics.traffic.badge', 'Context Hygiene'))}</span>
      </div>
      <div class="traffic-light-grid">
        ${TRAFFIC_LIGHT_GUIDE.zones
          .map(
            (z, idx) => `
          <div class="traffic-light-item">
            <span class="badge ${escapeHtml(z.tone)}">${escapeHtml(tb(`basics.traffic.zone${idx}.badge`, z.badge))}</span>
            <div style="margin-top:4px;"><strong>${escapeHtml(tb(`basics.traffic.zone${idx}.title`, z.title))}</strong></div>
            <p class="helper-text" style="margin:4px 0 0;">${escapeHtml(tb(`basics.traffic.zone${idx}.detail`, z.detail))}</p>
          </div>`
          )
          .join('')}
      </div>
      <ul class="academy-list">
        ${TRAFFIC_LIGHT_GUIDE.metrics
          .map(
            (m, idx) =>
              `<li><strong>${escapeHtml(tb(`basics.traffic.metric${idx}.label`, m.label))}:</strong> ${escapeHtml(tb(`basics.traffic.metric${idx}.detail`, m.detail))}</li>`
          )
          .join('')}
      </ul>
    </article>
  `;
}

function renderHandoffChecklist() {
  const handoffPrompt = tb('basics.playbook.promptText', MILESTONE_HANDOFF_PROMPT);
  return `
    <article class="card academy-subcard">
      <div class="section-header">
        <div>
          <h3>${escapeHtml(tb('basics.handoff.title', 'Handoff to a New Chat (Complete Beginner Guide)'))}</h3>
          <p class="helper-text">${escapeHtml(tb('basics.handoff.subtitle', 'Rotate to a fresh chat whenever a milestone ends or replies feel sluggish.'))}</p>
        </div>
        <span class="badge badge-on">${escapeHtml(tb('basics.handoff.badge', 'Safe Reset'))}</span>
      </div>
      <ol class="academy-ordered-list">
        ${HANDOFF_COMPARISON.checklist
          .map((step, idx) => `<li>${escapeHtml(tb(`basics.handoff.step${idx}`, step))}</li>`)
          .join('')}
      </ol>
      <div class="playbook-box">
        <div class="section-header" style="margin-bottom:6px;">
          <strong>${escapeHtml(tb('basics.playbook.title', CLEAN_CHAT_PLAYBOOK.title))}</strong>
          <button class="primary-btn copy-handoff-prompt-btn" type="button">${escapeHtml(tb('basics.playbook.copyBtn', 'Copy Handoff Prompt'))}</button>
        </div>
        <ul class="academy-list">
          ${CLEAN_CHAT_PLAYBOOK.steps
            .map((s, idx) => `<li>${escapeHtml(tb(`basics.playbook.step${idx}`, s))}</li>`)
            .join('')}
        </ul>
        <p class="helper-text" style="margin:8px 0 4px;"><strong>${escapeHtml(tb('basics.playbook.endSignalsTitle', 'Exact signals to end & archive a chat:'))}</strong></p>
        <ul class="academy-list">
          ${CLEAN_CHAT_PLAYBOOK.endSignals
            .map((sig, idx) => `<li>${escapeHtml(tb(`basics.playbook.endSignal${idx}`, sig))}</li>`)
            .join('')}
        </ul>
        <div class="helper-text muted" style="margin-top:6px;"><strong>${escapeHtml(tb('basics.playbook.promptPreviewLabel', 'Handoff Prompt preview:'))}</strong> ${escapeHtml(handoffPrompt)}</div>
      </div>
      <div class="handoff-grid">
        <div class="handoff-col handoff-kept">
          <div class="visibility-col-head">
            <span class="badge badge-on">${escapeHtml(tb('basics.handoff.keptBadge', 'What Is Kept'))}</span>
            <strong>${escapeHtml(tb('basics.handoff.keptTitle', 'Safe on Your Computer'))}</strong>
          </div>
          <ul class="academy-list">
            ${HANDOFF_COMPARISON.kept
              .map((item, idx) => `<li>${escapeHtml(tb(`basics.handoff.kept${idx}`, item))}</li>`)
              .join('')}
          </ul>
        </div>
        <div class="handoff-col handoff-lost">
          <div class="visibility-col-head">
            <span class="badge badge-warn">${escapeHtml(tb('basics.handoff.lostBadge', 'What Is Lost'))}</span>
            <strong>${escapeHtml(tb('basics.handoff.lostTitle', 'Left Behind in Old Chat'))}</strong>
          </div>
          <ul class="academy-list">
            ${HANDOFF_COMPARISON.lost
              .map((item, idx) => `<li>${escapeHtml(tb(`basics.handoff.lost${idx}`, item))}</li>`)
              .join('')}
          </ul>
        </div>
      </div>
    </article>
  `;
}

function renderToolComparisonTable() {
  const colType = tb('basics.compare.colType', 'Tool Type');
  const colWhat = tb('basics.compare.colWhat', 'What It Is');
  const colLoads = tb('basics.compare.colLoads', 'How It Loads');
  const colHave = tb('basics.compare.colHave', 'When to Have It');
  const colAvoid = tb('basics.compare.colAvoid', 'When NOT to Have It');
  return `
    <article class="card academy-subcard">
      <div class="section-header">
        <div>
          <h3>${escapeHtml(tb('basics.compare.title', 'Visual Comparison: MCP vs. Skills vs. Plugins vs. Platform Built-Ins'))}</h3>
          <p class="helper-text">${escapeHtml(tb('basics.compare.subtitle', 'Notice how Skills use progressive disclosure (lightweight!) while MCPs use always-loaded schemas on every turn.'))}</p>
        </div>
        <span class="badge badge-accent">${escapeHtml(tb('basics.compare.badge', 'Token Smart'))}</span>
      </div>
      <div class="compare-table-wrap">
        <table class="compare-table compare-table-responsive">
          <thead>
            <tr>
              <th>${escapeHtml(colType)}</th>
              <th>${escapeHtml(colWhat)}</th>
              <th>${escapeHtml(colLoads)}</th>
              <th>${escapeHtml(colHave)}</th>
              <th>${escapeHtml(colAvoid)}</th>
            </tr>
          </thead>
          <tbody>
            ${TOOL_COMPARISON_ROWS.map(
              (row, idx) => `
              <tr>
                <td data-label="${escapeHtml(colType)}"><strong>${escapeHtml(tb(`basics.compare.row${idx}.name`, row.name))}</strong><br/><span class="badge badge-accent">${escapeHtml(tb(`basics.compare.row${idx}.badge`, row.badge))}</span></td>
                <td data-label="${escapeHtml(colWhat)}">${escapeHtml(tb(`basics.compare.row${idx}.what`, row.what))}</td>
                <td data-label="${escapeHtml(colLoads)}">${escapeHtml(tb(`basics.compare.row${idx}.howItLoads`, row.howItLoads))}</td>
                <td data-label="${escapeHtml(colHave)}">${escapeHtml(tb(`basics.compare.row${idx}.whenToHave`, row.whenToHave))}</td>
                <td data-label="${escapeHtml(colAvoid)}">${escapeHtml(tb(`basics.compare.row${idx}.whenNotToHave`, row.whenNotToHave))}</td>
              </tr>`
            ).join('')}
          </tbody>
        </table>
      </div>
    </article>
  `;
}

function renderBuilderStagesCard() {
  return `
    <article class="card academy-subcard">
      <div class="section-header">
        <div>
          <h3>${escapeHtml(tb('basics.stages.title', 'The Progressive AI Builder Path (Stages 1–3)'))}</h3>
          <p class="helper-text">${escapeHtml(tb('basics.stages.subtitle', 'Grow from saving weekly quotas with free web chats to running Claude Code + Antigravity together locally.'))}</p>
        </div>
      </div>
      <div class="academy-grid">
        ${BUILDER_STAGES.map(
          (item, idx) => `
          <div class="item-card">
            <div class="item-top">
              <div class="item-title">${escapeHtml(tb(`basics.stages.s${idx}.stage`, item.stage))}</div>
              <span class="badge badge-accent">${escapeHtml(tb(`basics.stages.s${idx}.badge`, item.badge))}</span>
            </div>
            <p class="item-desc">${escapeHtml(tb(`basics.stages.s${idx}.summary`, item.summary))}</p>
          </div>`
        ).join('')}
      </div>
    </article>
  `;
}

function renderTosPolicyCard() {
  return `
    <article class="card academy-subcard tos-note-card">
      <div class="section-header">
        <div>
          <h3>${escapeHtml(tb('basics.tos.title', TOS_POLICY_NOTE.title))}</h3>
          <p class="helper-text">${escapeHtml(tb('basics.tos.tip', TOS_POLICY_NOTE.tip))}</p>
        </div>
        <span class="badge badge-accent">${escapeHtml(tb('basics.tos.badge', 'Account Safety'))}</span>
      </div>
      <ul class="academy-list">
        <li>${escapeHtml(tb('basics.tos.allowed', TOS_POLICY_NOTE.allowed))}</li>
        <li>${escapeHtml(tb('basics.tos.notAllowed', TOS_POLICY_NOTE.notAllowed))}</li>
      </ul>
    </article>
  `;
}

function renderLevelSection(level, isHidden) {
  return `
    <section class="academy-section${isHidden ? ' hidden' : ''}" data-academy-section="${escapeHtml(level.id)}">
      <article class="card academy-level-banner">
        <div class="section-header">
          <div>
            <h2>${escapeHtml(tb(`basics.level.${level.id}.title`, level.title))}</h2>
            <p class="helper-text">${escapeHtml(tb(`basics.level.${level.id}.subtitle`, level.subtitle))}</p>
          </div>
          <span class="badge badge-accent">${escapeHtml(tb(`basics.level.${level.id}.badge`, level.badge))}</span>
        </div>
      </article>
      ${level.includeComparisonTable ? renderToolComparisonTable() : ''}
      <div class="academy-grid">
        ${level.lessons.map((lesson, idx) => renderLessonCard(lesson, level.id, idx)).join('')}
      </div>
      ${level.includeTrafficLight ? renderTrafficLightGuideCard() : ''}
      ${level.includeHandoff ? renderHandoffChecklist() : ''}
      ${level.includeBuilderStages ? renderBuilderStagesCard() : ''}
      ${level.includeTosNote ? renderTosPolicyCard() : ''}
    </section>
  `;
}

function renderPowerUpsSection(isHidden) {
  const copyLabel = tb('basics.powerups.copyBtn', 'Copy Prompt');
  return `
    <section class="academy-section${isHidden ? ' hidden' : ''}" data-academy-section="powerups">
      <article class="card academy-level-banner">
        <div class="section-header">
          <div>
            <h2>${escapeHtml(tb('basics.powerups.title', 'One-Click Prompt Power-Ups Toolkit'))}</h2>
            <p class="helper-text">${escapeHtml(tb('basics.powerups.subtitle', 'Copy any ready-made prompt below into Antigravity chat to get clearer answers, safer plans, or reusable skills.'))}</p>
          </div>
          <span class="badge badge-on">${escapeHtml(tb('basics.powerups.badge', '5 Copy-Paste Cards'))}</span>
        </div>
      </article>
      <div class="powerup-grid">
        ${PROMPT_POWER_UPS.map(
          (card) => `
          <article class="item-card powerup-card">
            <div class="item-top">
              <div class="item-title">${escapeHtml(tb(`basics.powerups.${card.id}.title`, card.title))}</div>
              <span class="badge badge-accent">${escapeHtml(tb(`basics.powerups.${card.id}.badge`, card.badge))}</span>
            </div>
            <p class="item-desc">${escapeHtml(tb(`basics.powerups.${card.id}.when`, card.when))}</p>
            <pre class="powerup-prompt-preview">${escapeHtml(tb(`basics.powerups.${card.id}.prompt`, card.prompt))}</pre>
            <div class="card-footer">
              <div class="card-actions">
                <button class="primary-btn copy-powerup-btn" type="button" data-powerup-id="${escapeHtml(card.id)}">${escapeHtml(copyLabel)}</button>
              </div>
            </div>
          </article>`
        ).join('')}
      </div>
    </section>
  `;
}

/**
 * Builds the normalized searchable text haystack for a command card, including quota tips, group tips, and availability.
 */
export function commandSearchText(cmd, group = null) {
  const locAvail =
    cmd?.availability === 'App Only'
      ? tb('basics.commands.availAppOnly', 'App Only')
      : cmd?.availability
        ? tb('basics.commands.availCliApp', 'CLI / App')
        : '';
  const locWhat = cmd?.command ? tb(`basics.commands.cmd.${cmd.command}.what`, cmd.what) : cmd?.what;
  const locWhen = cmd?.command ? tb(`basics.commands.cmd.${cmd.command}.when`, cmd.when) : cmd?.when;
  const locQuota =
    cmd?.quotaTip && cmd?.command ? tb(`basics.commands.cmd.${cmd.command}.quotaTip`, cmd.quotaTip) : cmd?.quotaTip;
  const locExample = cmd?.command
    ? tb(`basics.commands.cmd.${cmd.command}.examplePrompt`, cmd.examplePrompt)
    : cmd?.examplePrompt;
  const locGroupTitle = group?.id ? tb(`basics.commands.group.${group.id}.title`, group.title) : group?.title;
  const locGroupTip = group?.id ? tb(`basics.commands.group.${group.id}.tip`, group.tip) : group?.tip;

  return [
    cmd?.command,
    cmd?.availability,
    locAvail,
    cmd?.what,
    locWhat,
    cmd?.when,
    locWhen,
    cmd?.quotaTip,
    locQuota,
    cmd?.examplePrompt,
    locExample,
    group?.title,
    locGroupTitle,
    group?.tip,
    locGroupTip,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * Deterministically checks whether a command (or rendered command card metadata) matches a search query and selected group filter.
 */
export function matchesCommandFilter(item, { query = '', groupId = 'all', group = null } = {}) {
  const itemGroup = item?.group ?? item?.groupId;
  const matchesGroup = groupId === 'all' || itemGroup === groupId;
  if (!matchesGroup) return false;
  const normalized = String(query || '').trim().toLowerCase();
  if (!normalized) return true;
  const haystack = typeof item?.searchText === 'string' ? item.searchText.toLowerCase() : commandSearchText(item, group);
  return haystack.includes(normalized);
}

function renderCommandsSection(isHidden) {
  const availAppOnly = tb('basics.commands.availAppOnly', 'App Only');
  const availCliApp = tb('basics.commands.availCliApp', 'CLI / App');
  const quotaBadge = tb('basics.commands.quotaBadge', 'Quota / Plan Tip');
  const whatLabel = tb('basics.commands.whatLabel', 'What:');
  const whenLabel = tb('basics.commands.whenLabel', 'When:');
  const copyCmdLabel = tb('basics.commands.copyBtn', 'Copy Command');

  return `
    <section class="academy-section${isHidden ? ' hidden' : ''}" data-academy-section="commands">
      <article class="card academy-level-banner">
        <div class="section-header">
          <div>
            <h2>${escapeHtml(tb('basics.commands.title', 'Must-Remember Antigravity Commands Cheat Sheet'))}</h2>
            <p class="helper-text">${escapeHtml(tb('basics.commands.subtitle', 'Search or filter across all 6 workflow groups and copy ready-to-use example prompts in one click.'))}</p>
          </div>
          <span id="commandMatchCount" class="badge badge-accent">${escapeHtml(tb('basics.commands.countBadge', `${ANTIGRAVITY_COMMANDS.length} commands`, { count: ANTIGRAVITY_COMMANDS.length }))}</span>
        </div>
        <div class="command-controls">
          <input id="commandSearchInput" class="text-input" type="search" placeholder="${escapeHtml(tb('basics.commands.searchPlaceholder', 'Search commands by name, purpose, or example (e.g. /plan, quota, undo)...'))}" aria-label="${escapeHtml(tb('basics.commands.searchAria', 'Search Antigravity commands'))}" />
          <div class="filter-pills command-group-pills" role="group" aria-label="${escapeHtml(tb('basics.commands.filterAria', 'Filter commands by group'))}">
            <button class="filter-pill cmd-group-pill active" type="button" data-cmd-group="all">${escapeHtml(tb('basics.commands.allGroups', 'All Groups'))}</button>
            ${COMMAND_GROUPS.map(
              (grp) =>
                `<button class="filter-pill cmd-group-pill" type="button" data-cmd-group="${escapeHtml(grp.id)}">${escapeHtml(tb(`basics.commands.group.${grp.id}.title`, grp.title))}</button>`
            ).join('')}
          </div>
        </div>
      </article>

      <div id="commandEmptyState" class="empty-state hidden">
        <strong>${escapeHtml(tb('basics.commands.emptyTitle', 'No commands match that search yet'))}</strong>
        ${escapeHtml(tb('basics.commands.emptyBody', 'Try clearing the search box or switching back to All Groups.'))}
      </div>

      ${COMMAND_GROUPS.map((group) => {
        const items = ANTIGRAVITY_COMMANDS.filter((c) => c.group === group.id);
        const groupTitle = tb(`basics.commands.group.${group.id}.title`, group.title);
        const groupTip = tb(`basics.commands.group.${group.id}.tip`, group.tip);
        return `
          <div class="card command-group-block" data-cmd-group-block="${escapeHtml(group.id)}">
            <div class="section-header">
              <div>
                <h3>${escapeHtml(groupTitle)}</h3>
                <p class="helper-text">${escapeHtml(groupTip)}</p>
              </div>
              <span class="badge badge-off">${escapeHtml(tb('basics.commands.countBadge', `${items.length} commands`, { count: items.length }))}</span>
            </div>
            <div class="command-grid">
              ${items
                .map((cmd) => {
                  const availLabel = cmd.availability === 'App Only' ? availAppOnly : availCliApp;
                  const locWhat = tb(`basics.commands.cmd.${cmd.command}.what`, cmd.what);
                  const locWhen = tb(`basics.commands.cmd.${cmd.command}.when`, cmd.when);
                  const locQuotaTip = cmd.quotaTip ? tb(`basics.commands.cmd.${cmd.command}.quotaTip`, cmd.quotaTip) : '';
                  const locExample = tb(`basics.commands.cmd.${cmd.command}.examplePrompt`, cmd.examplePrompt);
                  return `
                <article
                  class="item-card command-card"
                  data-cmd-group="${escapeHtml(cmd.group)}"
                  data-cmd-search="${escapeHtml(commandSearchText(cmd, group))}"
                >
                  <div class="item-top">
                    <code class="command-code">${escapeHtml(cmd.command)}</code>
                    <div class="badge-row">
                      <span class="badge ${cmd.availability === 'App Only' ? 'badge-warn' : 'badge-accent'}">${escapeHtml(availLabel)}</span>
                      ${locQuotaTip ? `<span class="badge badge-warn" data-tooltip="${escapeHtml(locQuotaTip)}">${escapeHtml(quotaBadge)}</span>` : ''}
                    </div>
                  </div>
                  <p class="item-desc"><strong>${escapeHtml(whatLabel)}</strong> ${escapeHtml(locWhat)}</p>
                  <p class="helper-text" style="margin:0;"><strong>${escapeHtml(whenLabel)}</strong> ${escapeHtml(locWhen)}</p>
                  ${locQuotaTip ? `<div class="warning-box">${escapeHtml(locQuotaTip)}</div>` : ''}
                  <div class="command-example-box">
                    <code>${escapeHtml(locExample)}</code>
                  </div>
                  <div class="card-footer">
                    <button class="secondary-btn copy-command-btn" type="button" data-command-id="${escapeHtml(cmd.command)}">${escapeHtml(copyCmdLabel)}</button>
                  </div>
                </article>`;
                })
                .join('')}
            </div>
          </div>
        `;
      }).join('')}
    </section>
  `;
}

export function renderLanguagePickerResults(ranked) {
  const list = Array.isArray(ranked) && ranked.length > 0 ? ranked : pickRecommendedLanguages();
  const top = list[0];
  const whyShines = tb('basics.langPicker.whyShines', 'Why it shines:');
  const keepInMind = tb('basics.langPicker.keepInMind', 'Keep in mind:');
  const firstStep = tb('basics.langPicker.firstStep', 'First step:');
  return `
    <div class="picker-winner-card">
      <div class="item-top">
        <div class="item-title">${escapeHtml(tb('basics.langPicker.topRecommended', '#1 Recommended: {name}', { name: top.name }))}</div>
        <span class="badge badge-on">${escapeHtml(top.rankLabel)}</span>
      </div>
      <p class="item-desc">${escapeHtml(top.reason)}</p>
      <p class="helper-text"><strong>${escapeHtml(whyShines)}</strong> ${escapeHtml(top.strengths)}</p>
      <p class="helper-text"><strong>${escapeHtml(keepInMind)}</strong> ${escapeHtml(top.watchOut)}</p>
      <p class="helper-text"><strong>${escapeHtml(firstStep)}</strong> ${escapeHtml(top.starterTip)}</p>
    </div>
    <div class="picker-runners">
      ${list
        .slice(1)
        .map(
          (item) => `
        <div class="hog-row picker-runner-row">
          <div class="hog-info">
            <strong>#${item.rank} ${escapeHtml(item.name)} — ${escapeHtml(item.tagline)}</strong>
            <span>${escapeHtml(item.reason)}</span>
          </div>
          <span class="badge badge-off">${escapeHtml(item.rankLabel)}</span>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function renderLanguagePickerSection(isHidden) {
  const defaultGoal = 'web';
  const defaultPriority = 'beginner-friendly';
  const defaultExperience = 'beginner';
  const initialRanked = pickRecommendedLanguages({
    goal: defaultGoal,
    priority: defaultPriority,
    experience: defaultExperience,
  });

  return `
    <section class="academy-section${isHidden ? ' hidden' : ''}" data-academy-section="languages">
      <article class="card academy-subcard">
        <div class="section-header">
          <div>
            <h2>${escapeHtml(tb('basics.langPicker.title', 'Which Language Fits My Project? (Offline Picker)'))}</h2>
            <p class="helper-text">${escapeHtml(tb('basics.langPicker.subtitle', 'Choose your goal, top priority, and experience level for an instant offline match across Python, JavaScript/TypeScript, Rust, C++, and C.'))}</p>
          </div>
          <button id="langAskAiBtn" class="primary-btn" type="button" data-tooltip="${escapeHtml(tb('basics.langPicker.askAiTooltip', 'Open a zero-API prompt you can paste into any AI chat for tailored starter steps.'))}">${escapeHtml(tb('basics.langPicker.askAiBtn', 'Ask AI About This Stack'))}</button>
        </div>

        <div class="picker-controls">
          <div>
            <label class="field-label" for="langGoalSelect">${escapeHtml(tb('basics.langPicker.goalLabel', '1. What are you building?'))}</label>
            <select id="langGoalSelect" class="select-input">
              ${LANGUAGE_PICKER_OPTIONS.goals
                .map((opt) => `<option value="${escapeHtml(opt.value)}" ${opt.value === defaultGoal ? 'selected' : ''}>${escapeHtml(tb(`basics.langPicker.goal.${opt.value}`, opt.label))}</option>`)
                .join('')}
            </select>
          </div>
          <div>
            <label class="field-label" for="langPrioritySelect">${escapeHtml(tb('basics.langPicker.priorityLabel', '2. What matters most?'))}</label>
            <select id="langPrioritySelect" class="select-input">
              ${LANGUAGE_PICKER_OPTIONS.priorities
                .map((opt) => `<option value="${escapeHtml(opt.value)}" ${opt.value === defaultPriority ? 'selected' : ''}>${escapeHtml(tb(`basics.langPicker.priority.${opt.value}`, opt.label))}</option>`)
                .join('')}
            </select>
          </div>
          <div>
            <label class="field-label" for="langExperienceSelect">${escapeHtml(tb('basics.langPicker.experienceLabel', '3. Your coding comfort'))}</label>
            <select id="langExperienceSelect" class="select-input">
              ${LANGUAGE_PICKER_OPTIONS.experiences
                .map((opt) => `<option value="${escapeHtml(opt.value)}" ${opt.value === defaultExperience ? 'selected' : ''}>${escapeHtml(tb(`basics.langPicker.experience.${opt.value}`, opt.label))}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div id="languagePickerResults" class="picker-results-wrap">
          ${renderLanguagePickerResults(initialRanked)}
        </div>
      </article>
    </section>
  `;
}

/**
 * Renders the 3-Level Novice Engineering Academy, Prompt Power-Ups, Interactive Commands Cheat Sheet, and Offline Language Picker.
 * Pure HTML renderer (zero top-level DOM/window dependency).
 */
export function renderBasicsGuide(learnedCount = 0, totalLearnables = 0, activeSection = 'level1', { showBack = false } = {}) {
  const validSection =
    activeSection === 'all'
      ? 'all'
      : ACADEMY_SECTIONS.some((s) => s.id === activeSection)
        ? activeSection
        : 'level1';
  const totalCount = Math.max(learnedCount, totalLearnables);
  const isHidden = (sectionId) => validSection !== 'all' && validSection !== sectionId;
  const backLabel = tb('basics.backAria', 'Back');

  return `
    <section class="basics-stack">
      <article class="card academy-hero">
        <div class="section-header">
          <div class="modal-title-row">
            <button id="basicsBackBtn" class="modal-back-btn${showBack ? '' : ' hidden'}" type="button" aria-label="${escapeHtml(backLabel)}" title="${escapeHtml(backLabel)}">←</button>
            <div>
              <h2>${escapeHtml(tb('basics.title', 'Antigravity Basics 101 — Novice Engineering Academy'))}</h2>
              <p class="helper-text">${escapeHtml(tb('basics.subtitle', 'Plain-English guides, copy-paste prompts, and interactive tools—100% local with zero AI keys needed.'))}</p>
            </div>
          </div>
          <span class="badge badge-accent">${escapeHtml(tb('basics.exploredBadge', `${learnedCount} / ${totalCount} explored`, { learned: learnedCount, total: totalCount }))}</span>
        </div>
        <div class="filter-pills academy-subnav" role="tablist" aria-label="${escapeHtml(tb('basics.sectionsAria', 'Academy sections'))}">
          ${ACADEMY_SECTIONS.map((sec) => {
            const secKeyMap = {
              all: 'basics.sectionAll',
              level1: 'basics.sectionLevel1',
              level2: 'basics.sectionLevel2',
              level3: 'basics.sectionLevel3',
              powerups: 'basics.sectionPowerups',
              commands: 'basics.sectionCommands',
              languages: 'basics.sectionLanguages',
            };
            const secLabel = tb(secKeyMap[sec.id] || '', sec.label);
            return `
            <button
              class="filter-pill academy-nav-pill${sec.id === validSection ? ' active' : ''}"
              type="button"
              role="tab"
              aria-selected="${sec.id === validSection ? 'true' : 'false'}"
              data-academy-tab="${escapeHtml(sec.id)}"
            >
              ${escapeHtml(secLabel)}
            </button>`;
          }).join('')}
        </div>
      </article>

      ${ACADEMY_LEVELS.map((level) => renderLevelSection(level, isHidden(level.id))).join('')}
      ${renderPowerUpsSection(isHidden('powerups'))}
      ${renderCommandsSection(isHidden('commands'))}
      ${renderLanguagePickerSection(isHidden('languages'))}
    </section>
  `;
}

async function copyWithPopoverFallback({ text, title, popoverEl, onToast, successMsg }) {
  const copied = await copyTextSafely(text);
  if (copied) {
    onToast?.(successMsg);
    return;
  }
  if (popoverEl) {
    openPromptPopover({
      popoverEl,
      title,
      subtitle: tb('basics.copy.restrictedSubtitle', 'Clipboard permission was restricted here—select and copy this text directly.'),
      promptText: text,
      copyToast: successMsg,
      rows: 7,
      onToast: (msg) => onToast?.(msg),
    });
    onToast?.(tb('basics.copy.openedToast', 'Prompt box opened above—select and copy it directly.'));
    return;
  }
  onToast?.(tb('basics.copy.fallbackToast', 'Select and copy the text directly.'));
}

/**
 * Wires interactive handlers for Basics 101 sub-navigation, Power-Ups, Command Search/Filter, and the Offline Language Picker.
 */
export function wireBasicsGuideHandlers({ containerEl, popoverEl = null, onBack = null, onSectionChange = null, onToast = null } = {}) {
  if (!containerEl) return;

  const backBtn = containerEl.querySelector('#basicsBackBtn');
  if (backBtn && typeof onBack === 'function') {
    backBtn.classList.remove('hidden');
    backBtn.addEventListener('click', () => onBack());
  }

  function switchAcademySection(sectionId) {
    const target =
      sectionId === 'all'
        ? 'all'
        : ACADEMY_SECTIONS.some((s) => s.id === sectionId)
          ? sectionId
          : 'level1';
    containerEl.querySelectorAll('.academy-nav-pill').forEach((pill) => {
      const active = pill.dataset.academyTab === target;
      pill.classList.toggle('active', active);
      pill.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    containerEl.querySelectorAll('.academy-section').forEach((sec) => {
      const id = sec.dataset.academySection;
      sec.classList.toggle('hidden', target !== 'all' && id !== target);
    });
    onSectionChange?.(target);
  }

  containerEl.querySelectorAll('.academy-nav-pill').forEach((pill) => {
    pill.addEventListener('click', () => switchAcademySection(pill.dataset.academyTab));
  });

  containerEl.querySelectorAll('.academy-jump-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sectionId = btn.dataset.jumpSection;
      switchAcademySection(sectionId);
      Array.from(containerEl.querySelectorAll('[data-academy-section]') || [])
        .find((el) => el.dataset?.academySection === sectionId)
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    });
  });

  const powerupMap = new Map(PROMPT_POWER_UPS.map((p) => [p.id, p]));
  containerEl.querySelectorAll('.copy-powerup-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = powerupMap.get(btn.dataset.powerupId);
      if (!item) return;
      const locTitle = tb(`basics.powerups.${item.id}.title`, item.title);
      const locPrompt = tb(`basics.powerups.${item.id}.prompt`, item.prompt);
      await copyWithPopoverFallback({
        text: locPrompt,
        title: tb('basics.copy.powerupTitle', 'Prompt Power-Up: {title}', { title: locTitle }),
        popoverEl,
        onToast,
        successMsg: tb('basics.copy.powerupToast', 'Copied "{title}"! Paste it into Antigravity chat.', { title: locTitle }),
      });
    });
  });

  containerEl.querySelectorAll('.copy-handoff-prompt-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const locPrompt = tb('basics.playbook.promptText', MILESTONE_HANDOFF_PROMPT);
      await copyWithPopoverFallback({
        text: locPrompt,
        title: tb('basics.copy.handoffTitle', 'Milestone Handoff Prompt'),
        popoverEl,
        onToast,
        successMsg: tb('basics.copy.handoffToast', 'Copied Milestone Handoff Prompt! Paste it into your chat before starting a fresh one.'),
      });
    });
  });

  const commandMap = new Map(ANTIGRAVITY_COMMANDS.map((c) => [c.command, c]));
  containerEl.querySelectorAll('.copy-command-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cmd = commandMap.get(btn.dataset.commandId);
      if (!cmd) return;
      const locExample = tb(`basics.commands.cmd.${cmd.command}.examplePrompt`, cmd.examplePrompt);
      await copyWithPopoverFallback({
        text: locExample,
        title: tb('basics.copy.commandTitle', 'Command Example: {command}', { command: cmd.command }),
        popoverEl,
        onToast,
        successMsg: tb('basics.copy.commandToast', 'Copied {command} example! Paste it into Antigravity chat.', { command: cmd.command }),
      });
    });
  });

  let selectedCmdGroup = 'all';
  const cmdSearchInput = containerEl.querySelector('#commandSearchInput');
  const cmdMatchCount = containerEl.querySelector('#commandMatchCount');
  const cmdEmptyState = containerEl.querySelector('#commandEmptyState');

  function applyCommandFilter() {
    const query = cmdSearchInput?.value || '';
    let visibleCount = 0;

    containerEl.querySelectorAll('.command-group-block').forEach((block) => {
      const blockGroup = block.dataset.cmdGroupBlock;
      let groupVisible = 0;

      block.querySelectorAll('.command-card').forEach((card) => {
        const show = matchesCommandFilter(
          { groupId: card.dataset.cmdGroup, searchText: card.dataset.cmdSearch || '' },
          { query, groupId: selectedCmdGroup }
        );
        card.classList.toggle('hidden', !show);
        if (show) {
          groupVisible += 1;
          visibleCount += 1;
        }
      });

      const showBlock = (selectedCmdGroup === 'all' || blockGroup === selectedCmdGroup) && groupVisible > 0;
      block.classList.toggle('hidden', !showBlock);
    });

    if (cmdMatchCount) {
      cmdMatchCount.textContent = tb('basics.commands.matchCount', '{visible} of {total} commands', {
        visible: visibleCount,
        total: ANTIGRAVITY_COMMANDS.length,
      });
    }
    if (cmdEmptyState) {
      cmdEmptyState.classList.toggle('hidden', visibleCount > 0);
    }
  }

  cmdSearchInput?.addEventListener('input', applyCommandFilter);
  containerEl.querySelectorAll('.cmd-group-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      selectedCmdGroup = pill.dataset.cmdGroup || 'all';
      containerEl.querySelectorAll('.cmd-group-pill').forEach((p) => p.classList.toggle('active', p === pill));
      applyCommandFilter();
    });
  });

  const goalEl = containerEl.querySelector('#langGoalSelect');
  const priorityEl = containerEl.querySelector('#langPrioritySelect');
  const expEl = containerEl.querySelector('#langExperienceSelect');
  const resultsEl = containerEl.querySelector('#languagePickerResults');

  function getPickerSelection() {
    return {
      goal: goalEl?.value || 'web',
      priority: priorityEl?.value || 'beginner-friendly',
      experience: expEl?.value || 'beginner',
    };
  }

  function updateLanguageResults() {
    if (!resultsEl) return;
    const ranked = pickRecommendedLanguages(getPickerSelection());
    resultsEl.innerHTML = renderLanguagePickerResults(ranked);
  }

  goalEl?.addEventListener('change', updateLanguageResults);
  priorityEl?.addEventListener('change', updateLanguageResults);
  expEl?.addEventListener('change', updateLanguageResults);

  containerEl.querySelector('#langAskAiBtn')?.addEventListener('click', async () => {
    const selection = getPickerSelection();
    const ranked = pickRecommendedLanguages(selection);
    const promptText = buildLanguageAskAiPrompt({ ...selection, topMatch: ranked[0], ranked });
    const title = tb('basics.copy.langTitle', 'Ask AI About {name}', { name: ranked[0].name });
    const subtitle = tb('basics.copy.langSubtitle', 'No API key needed. Copy this tailored prompt into Gemini, ChatGPT, or Claude.');
    const copyToast = tb('basics.copy.langToast', 'Copied stack prompt! Paste it into Gemini, ChatGPT, or Claude.');
    if (popoverEl) {
      openPromptPopover({
        popoverEl,
        title,
        subtitle,
        promptText,
        copyToast,
        rows: 9,
        onToast: (msg) => onToast?.(msg),
      });
      return;
    }
    await copyWithPopoverFallback({
      text: promptText,
      title,
      popoverEl,
      onToast,
      successMsg: copyToast,
    });
  });
}

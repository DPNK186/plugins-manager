---
trigger: glob
globs: src/web/**
description: Dark mode aesthetic, clean minimalist layout, and novice-friendly UX standards for the Side Panel UI.
---

# UI & Dark Mode Design Rules

- **Default Dark Mode:** Use a calm, modern dark palette matching Antigravity's dark theme (deep charcoal background `#0F1117`, elevated cards `#171A23`, subtle borders `#262B38`, crisp high-contrast off-white text `#F3F4F6`, muted secondary text `#9CA3AF`, and one clean accent color like `#60A5FA`). Include a simple Dark/Light toggle in the Settings Hub.
- **Side Panel First (Narrow & Wide Friendly):** Design responsively so the layout looks clean both in a narrow Antigravity Side Panel (380px to 500px wide) and when maximized (`Ctrl + Shift + M`). Avoid horizontal scrolling.
- **Clutter-Free Hierarchy:** Use clean cards, clear status badges (Native, Universal, Ported, New, Outdated), generous padding, and collapsible drawers for details so the main screen never feels overwhelming.
- **Tactile Feedback:** Highlight drag-and-drop zones clearly on hover, show instant toast confirmations when toggling or saving files, and always display a clear empty state with next steps if a folder has no items yet.

---
name: uiux
description: Audit and improve the UI/UX of the current project.
usage: /uiux <what to improve>
---

# /uiux

Review and improve the user interface of the project in the current workspace.

Request: {{task}}

First read the existing pages/components and identify the real problems. Then implement the improvements in this run — do not only describe them.

Focus on:
- visual hierarchy: one clear primary action per screen, consistent spacing scale, readable line lengths;
- typography: a deliberate type scale, comfortable line-height, no tiny text;
- colour: accessible contrast (WCAG AA), consistent tokens, dark/light behaviour if the project has it;
- motion: subtle, purposeful transitions; honour prefers-reduced-motion;
- states: hover, focus, active, disabled, loading, empty, error and success;
- mobile: touch targets at least 44 px, no horizontal scroll, a usable navigation pattern.

Keep the existing stack and design language. Report the concrete changes you made.

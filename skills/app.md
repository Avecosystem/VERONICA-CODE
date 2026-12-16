---
name: app
description: Build a complete working web application.
usage: /app <what the app does>
---

# /app

Build a complete, working web application in the current workspace.

Request: {{task}}

Deliver the whole application in this run — every file it needs (HTML, CSS, JavaScript, data/API layer, README). Do not stop at a plan or a fragment.

Quality bar:
- A clear state model: loading, empty, success and error states are all designed.
- Real CSS, in its own stylesheet (app.css): modern responsive CSS with :root custom properties for the colours, spacing, radii and type scale, grid/flex layouts, clamp() typography and at least one mobile breakpoint.
- Every control gets :hover, :focus-visible and :disabled states; a dark mode is wired with prefers-color-scheme when the design has one, and animations respect prefers-reduced-motion.
- Accessible forms with validation messages that are announced, not just red borders.
- Responsive layout that works from 360 px to a wide desktop.
- Data survives a reload (localStorage or a real backend), and destructive actions ask for confirmation.
- API keys and privileged calls stay on the server; the browser only sees public configuration.
- No placeholder pages, no dead buttons, no console errors.
- After the first complete version works, refine the interaction details.

Verification: run the available build/test command, or start the app and check the main flow.

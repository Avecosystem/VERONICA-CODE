---
name: web
description: Build a complete responsive website (HTML, CSS, JS).
usage: /web <what the site is>
---

# /web

Build a complete, production-quality website in the current workspace.

Request: {{task}}

Deliver the whole site in this run — every file it needs (HTML pages, CSS, JavaScript, images or inline SVG assets, and a README when useful). Do not stop at a plan or a fragment.

Quality bar:
- Semantic HTML5: header, nav, main, sections, footer; one h1 per page; meaningful alt text.
- Real CSS, in its own stylesheet (styles.css) — never bare markup with inline styles: modern responsive CSS with :root custom properties for the colours, spacing, radii and type scale, grid/flex layouts, clamp() typography and at least one mobile breakpoint. No framework unless the request asks for one.
- Every interactive element gets :hover, :focus-visible and :disabled states; a dark mode is wired with prefers-color-scheme when the design has one, and animations respect prefers-reduced-motion.
- Accessible by default: keyboard focus states, visible focus rings, labels, aria attributes where needed.
- Vanilla JavaScript with small, readable functions; no dead code, no console noise.
- Real content in the user's language and theme — no lorem ipsum, no "TODO", no placeholder links.
- If the request needs an API, use a small server-side endpoint or a public read-only API; never put a secret key in the browser.
- After the first complete version exists, polish it: spacing, typography, hover states, empty states, error states.

Verification: if a package.json exists, run its build or test command. For a static site, check that every referenced file exists.

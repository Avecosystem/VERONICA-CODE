---
name: diagram-design
description: Create editorial diagrams (54 types, HTML+SVG, brand-matched, no Mermaid slop).
usage: /diagram-design <what diagram to create>
---

# /diagram-design

Create editorial diagrams using Diagram Design (54 diagram types, self-contained HTML+SVG, brand-matched).

Request: {{task}}

Deliver a complete diagram in this run:
- Pick the right type from 54: Architecture, Flowchart, Sequence, State Machine, ER Model, Timeline, Swimlane, Quadrant, Radar, Loop, Nested, Tree, Org Chart, Layer Stack, Venn, Pyramid, Bar Chart, Treemap, Line Chart, Gantt, Scatter, High-Level, Process, Medallion, Data Flow, DP Integration, DP Security Matrix, Sankey, Fishbone, Wardley Map, Kanban, User Journey, Deployment, Dependency Graph, UML Class, Story Map, Database Schema, Polar Chart, Waterfall, Architecture Delta, Exploded Axonometric, Axonometric Plan, Heatmap, Service Blueprint, SBGN, Requirement Traceability, Event Modeling, Steps, Unit Grid, Schedule Network, Git Graph, Packet Structure, Procedure Chart
- Each type has 3 variants: minimal light, minimal dark, full-editorial
- Onboard to brand: "Onboard diagram-design to https://yoursite.com" pulls palette/fonts
- Output: one .html file with inline SVG (open by double-click, no build step, no JS)
- Redraws Mermaid, draw.io, Excalidraw, PlantUML files
- 4px grid placement, CI checks for overlaps/clipping
- Opinionated editorial style: one accent color for 1-2 key elements, 1px hairlines, no shadows

Quality bar:
- Agent states plan, writes HTML file in one run
- Brand-matched colors and typography
- Exportable to SVG or PNG
- Target density: 4/10 — every node earns its place
- Architecture type supports nested bands, traffic boxes, DDD context maps
- Architecture delta for Before/Changes/After comparisons

Verification: open the .html file in browser — verify layout, brand match, no overlaps.

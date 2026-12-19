# Interactive diagrams in Markdown

Place `::diagram{id="pipeline-timeline"}` on its own line. Use the same ID in each translation. The ID selects a registered component. Markdown cannot supply module paths or executable code.

The timeline assumes two available runners, whole minutes and no queue or startup delays. Its sequential duration is `Build + Test + Lint`. With independent linting the duration is `max(Build + Test, Lint)`. Both views use the sequential duration as the end of the time axis.

## Add a diagram

1. Add a title and a self-contained summary in both languages in [diagrams.ts](../src/i18n/diagrams.ts). Use a lowercase, hyphenated ID. The [registry](../src/utils/diagrams/registry.ts) derives the allowed IDs from these entries.
2. Keep calculations in a pure TypeScript module under `src/utils/diagrams/`. Test changes to the input and boundary cases with `node --test`.
3. Wrap the Svelte component in [DiagramFrame](../src/components/diagrams/DiagramFrame.svelte). Supply the locale, title, hint, caption, live status and reset behavior. Keep state per instance. Provide a text equivalent for the chart, keyboard controls and reduced-motion styles.
4. Register a lazy loader with a literal import path in [article-diagram.ts](../src/components/diagrams/article-diagram.ts). The custom element mounts the component near the viewport and unmounts it when Swup replaces the article. Leave the summary available until mounting succeeds.
5. Test the Markdown output, RSS fallback and browser interactions. Check two instances in the same article, navigation away and back, both languages, narrow layouts and dark mode. The browser tests insert the hosts into a local preview response so the published articles need no demo content.

The Markdown checker and RSS renderer share the same directive parser with the site. Run `pnpm check:markdown --include-drafts` while writing. Only published translations are compared with their originals.

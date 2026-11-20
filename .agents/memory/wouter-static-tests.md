---
name: Router links in static tests
description: Avoid browser-global failures when server-rendering UI tests that include Wouter links.
---

When rendering components with `renderToStaticMarkup` in the Node/Vitest environment, Wouter's `Link` can try to read the browser `location` global. If the test only needs to verify a presentational component, inject its link content as a `ReactNode`; mock Wouter when route behavior itself is under test.

**Why:** The static test environment has no browser globals, so a real router link fails before the component assertions run.

**How to apply:** Keep isolated UI tests independent of routing by injecting links or providing a focused router mock.

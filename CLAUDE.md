# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev      # Start dev server (Turbopack, outputs to .next/dev)
npm run build    # Production build (Turbopack by default)
npm run start    # Start production server
npm run lint     # Run ESLint directly (next lint was removed in v16)
```

## Stack

- **Next.js 16.2.4** — App Router, React Server Components
- **React 19.2** — includes View Transitions, `useEffectEvent`, Activity
- **Tailwind CSS v4** — configured via `@import "tailwindcss"` in globals.css, `@theme inline` for CSS variable tokens
- **TypeScript 5**

## Next.js 16 Breaking Changes (vs training data)

**Always async Request APIs** — `cookies()`, `headers()`, `draftMode()`, `params`, `searchParams` are fully async (synchronous compat removed):
```tsx
export default async function Page(props: PageProps<'/blog/[slug]'>) {
  const { slug } = await props.params
}
```

**`middleware` → `proxy`** — rename file to `proxy.ts`, export function as `proxy`. The `edge` runtime is NOT supported in `proxy`. Config flag `skipMiddlewareUrlNormalize` → `skipProxyUrlNormalize`.

**`next lint` removed** — use `eslint` CLI directly (already in `package.json`).

**`revalidateTag` requires 2nd arg** — `revalidateTag('tag', 'max')`. Use `updateTag` for immediate invalidation.

**`cacheLife`/`cacheTag` stable** — import from `next/cache` directly (no `unstable_` prefix).

**Parallel routes require `default.js`** — all `@slot` directories need explicit `default.js` or builds fail.

**`experimental.dynamicIO` → `cacheComponents`** — top-level config key.

**`experimental.turbopack` → `turbopack`** — top-level config key.

**React Compiler** — stable opt-in via `reactCompiler: true` in `next.config.ts`.

**Removed**: AMP support, `serverRuntimeConfig`/`publicRuntimeConfig` (use env vars), `devIndicators.appIsrStatus/buildActivity`, `unstable_rootParams`.

## Architecture

App Router only (`src/app/`). No Pages Router. Tailwind CSS v4 with `@import "tailwindcss"` syntax (not `@tailwind base/components/utilities`). CSS variables defined via `@theme inline` block.

Docs for this exact version: `node_modules/next/dist/docs/` — read before using APIs.

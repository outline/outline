Outline is a collaborative knowledge base. React + TypeScript frontend, Koa RPC API backend, PostgreSQL, Redis, and a Y.js real-time collaboration engine. Self-hosted or cloud.

- **`app/`** - React web app with MobX state, fully responsive
- **`server/`** - Koa API server, Sequelize ORM, background workers
- **`shared/`** - Shared types, utilities, and editor (Prosemirror)
- **`plugins/`** - Plugins that extend functionality

See docs/ARCHITECTURE.md for details.

## General

- Do not create new markdown (.md) files.
- Use early returns.
- Leave an empty line above every comment, unless it is the first line in a block.
- Do not replace smart quotes ("") or ('') with simple quotes.
- Do not add translation strings manually; they are extracted from the code.
- UI strings use US English and full grammar. Do not join two sentences with a comma.
- Use yarn. After a version change, run `yarn install`.
- For a `resolutions` security fix in a transitive dependency, target only the vulnerable descriptors found in `yarn.lock`, one entry per range, e.g. `"qs@npm:^6.5.2": "^6.14.2"`. Do not override the package globally.

## TypeScript

- Strict mode. Never use `any`; avoid `unknown` unless needed.
- Avoid type assertions (`as`, `!`).
- Always use curly braces for if statements.
- Do not use `#` private properties.
- Prefer `interface` over `type` for object shapes.
- Class member order: public static, public, protected, private.
- Exported members at the top of the file. Use named exports for new components and classes.
- All exported functions and classes need JSDoc: a description, then a blank line, then `@param`/`@returns` (start lowercase, end with a period) and `@throws` if applicable.

## React

- Functional components with hooks. Prefix event handlers with "handle".
- Do not import React unless used directly. Style with styled-components.
- Use semantic HTML and ARIA roles for accessibility.
- In components that stay mounted across navigation (layout, sidebar, command bar), do not use `useLocation`. Use `useLocationSelector`, or read `history.location` in effects and handlers.
- Give stable props to memoized and `observer` components, especially list rows. Do not create new arrays, objects, or JSX each render; use shared constants for empty arrays.
- Do not read `ref.current` during render to pass it to props or context. Keep the element in state with a callback ref.
- If the initial value of `useState` reads observables, use a lazy initializer.

## MobX

- Stores live in `app/stores/`. Keep business logic in stores, not components.
- Do not read an observable during render only for an effect or a per-item check. Use `useComputed` to derive a narrow value.
- Use `observable.map`, not a set, when observers check membership by key.
- Per-row store lookups must not scan a computed list such as `orderedData`.
- A context value provided near the app root must not change on navigation. Expose changing store values as getters.
- Deduplicate model/store fetches with `CoalescedFetch` or `KeyedCoalescedFetch`, not an `isFetching` early return.

## Database

- Create migrations with `yarn sequelize migration:create --name=add-field-to-table`, run with `yarn db:migrate`.
- Use transactions for multi-table operations.
- When filters constrain the same field, intersect them with `Op.and`; do not overwrite operators.
- Replace array or JSON attributes; do not mutate them in place. Reload the model in tests to verify.
- Schedule background work that depends on a transaction from `afterCommit`, with non-fatal scheduling.
- For row locks used only for non-key updates or soft deletes, use `LOCK.NO_KEY_UPDATE`, and set `lock.of` to the target model when includes or scopes add joins.
- For bulk deletions, load and delete each model in the transaction with request context, so processors receive per-item events.

## API and Auth

- Validate requests with schemas. Format responses with presenters.
- Keep routes thin; put logic in model methods, or commands if it spans models.
- Authorize with policies in `server/policies/` before data access.
- After loading a document or collection from a slug-accepting parameter, use the loaded model's `id` for later queries and writes.
- Use `Redis.ephemeralClient` for request-path caches, rate limits, and locks.
- Use error classes from `server/errors.ts`.

## Security

- Sanitize all user input. Do not expose sensitive information in errors.
- Keep secrets in environment variables. Never store sensitive data in plain text.
- Use the rateLimiter middleware for sensitive endpoints.
- Routes that change login credentials or authenticators must use `AuthenticationType.APP`.
- Always use `sanitizeUrl()` when setting `href` or `src` from user data in Prosemirror `toDOM`; it writes raw DOM.
- When reading untrusted response bodies or archives, enforce size and count limits while reading, not after buffering.
- Log through `Logger`, which removes credentials from log data with `server/logging/sanitize.ts`.

## Editor

- In editor mouse handlers, get the element with `getEventTargetElement`.

## Testing

- Run one file: `yarn test path/to/file.test.ts`. Avoid running full suites.
- Collocate tests in a `.test.ts` file. Do not create test directories.
- Server tests share a module registry. A server test that uses `vi.mock` or `vi.resetModules` must start with `// @vitest-isolate true`.
- Put mocks of external dependencies in `__mocks__`.

## Code quality

- `yarn lint` (Oxlint), `yarn format` (oxfmt), `yarn tsc`. Husky runs pre-commit hooks.

/**
 * The project does not install @types/node. This is the only piece of Node the
 * Playwright config reads; the specs themselves stay on Playwright's own API.
 */
declare const process: { env: Record<string, string | undefined> };

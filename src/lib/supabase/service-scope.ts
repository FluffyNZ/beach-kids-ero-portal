import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Lets a scheduled job (which has no signed-in person) read through the same
// loaders the pages use. Inside `withServiceClient(client, fn)`, and only
// there, `createClient()` returns `client` instead of the caller's session
// client. AsyncLocalStorage keeps the scope to this one call chain, so a
// page being served at the same moment is never affected.
//
// Only cron routes that have already checked CRON_SECRET may use this, and
// only to read: what they read is still sent only to management logins.

type AnyClient = unknown;
const scope = new AsyncLocalStorage<AnyClient>();

export function withServiceClient<T>(client: AnyClient, fn: () => Promise<T>): Promise<T> {
  return scope.run(client, fn);
}

/** The client for the current scope, or null outside one. */
export function scopedClient<T = any>(): T | null {
  return (scope.getStore() as T | undefined) ?? null;
}

import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { type MutationKey, QueryClient } from "@tanstack/react-query";
import type {
  PersistedClient,
  PersistQueryClientOptions,
} from "@tanstack/react-query-persist-client";

// Offline support without an on-device database (ADR 0004): the query cache and the queue of
// paused mutations are saved to key-value storage and restored on launch. This file is plain
// TypeScript so it runs in tests; `./index.tsx` wires it to MMKV, the network state and React.

/** Synchronous key-value storage, as MMKV is. */
export type KeyValueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** How long loaded data stays available offline: already opened recipes, Shopping List etc. */
export const OFFLINE_DATA_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

/**
 * A QueryClient whose cache and paused mutations persist to `storage`.
 * `buster` (e.g. the app version) discards a cache saved by a different build.
 */
export function createOfflineClient(storage: KeyValueStorage, { buster = "" } = {}) {
  const queryClient = new QueryClient({
    // Queries kept in memory as long as they are kept on disk, or the restore would drop them.
    defaultOptions: { queries: { gcTime: OFFLINE_DATA_MAX_AGE } },
  });
  const persistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
    persister: createAsyncStoragePersister({
      storage,
      key: "query-cache",
      serialize: (client) => JSON.stringify(asQueued(client)),
    }),
    maxAge: OFFLINE_DATA_MAX_AGE,
    buster,
    // Not only mutations paused while offline: also one waiting for its next retry, so an edit
    // isn't lost when the app is closed meanwhile.
    dehydrateOptions: { shouldDehydrateMutation: (m) => m.state.status === "pending" },
  };
  return { queryClient, persistOptions };
}

/**
 * Saves every pending mutation as paused, so `resumePausedMutations` sends it after a restart
 * (one saved while waiting for a retry would otherwise never run again).
 */
function asQueued(client: PersistedClient): PersistedClient {
  const mutations = client.clientState.mutations.map((m) =>
    m.state.status === "pending" ? { ...m, state: { ...m.state, isPaused: true } } : m,
  );
  return { ...client, clientState: { ...client.clientState, mutations } };
}

/** An API answer that was not a success; offline mutations throw it so a 4xx is not retried. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(`${message} failed with HTTP ${status}`);
  }
}

/**
 * Whether a queued mutation is tried again: always, until it succeeds, unless the server
 * rejected it for good (a 4xx other than timeout and rate limit). Such an edit can never land.
 */
export function shouldRetryOfflineMutation(_failureCount: number, error: unknown): boolean {
  if (!(error instanceof HttpError)) return true;
  const { status } = error;
  return !(status >= 400 && status < 500) || status === 408 || status === 429;
}

/** Waits 1 s before the first retry, doubling up to 5 minutes. */
export function offlineRetryDelay(failureCount: number): number {
  return Math.min(1000 * 2 ** failureCount, 5 * 60 * 1000);
}

/**
 * Registers a mutation that is queued while offline, survives an app restart and is sent once the
 * connection returns. Call `useMutation({ mutationKey })` to run it; don't pass a `mutationFn`.
 *
 * Must run before the cache is restored on launch (at module load), because a mutation restored
 * from storage gets its `mutationFn` from here: functions cannot be saved to disk.
 * Mutations with the same key run one at a time in the order they were made, so the server
 * sees edits in order and last-write-wins resolves to the latest one. Mutations of different keys
 * that must stay in order too (add, then edit the same thing) share a `scope`.
 */
export function registerOfflineMutation<TVariables, TData = unknown>(
  queryClient: QueryClient,
  mutationKey: MutationKey,
  options: {
    mutationFn: (variables: TVariables) => Promise<TData>;
    onSuccess?: (data: TData, variables: TVariables) => unknown;
    onError?: (error: Error, variables: TVariables) => unknown;
    scope?: string;
  },
) {
  queryClient.setMutationDefaults(mutationKey, {
    mutationFn: options.mutationFn as (variables: unknown) => Promise<unknown>,
    onSuccess: options.onSuccess as ((data: unknown, variables: unknown) => unknown) | undefined,
    onError: options.onError as ((error: Error, variables: unknown) => unknown) | undefined,
    scope: { id: options.scope ?? JSON.stringify(mutationKey) },
    // A request can fail while the device still counts as online (flaky network, a server
    // error): keep trying, with backoff, rather than lose the edit. Retries pause while offline,
    // and later mutations of the scope wait, so edits stay in order.
    retry: shouldRetryOfflineMutation,
    retryDelay: offlineRetryDelay,
  });
}

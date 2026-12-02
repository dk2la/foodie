import {
  MutationObserver,
  onlineManager,
  type QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from "@tanstack/react-query-persist-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOfflineClient, type KeyValueStorage, registerOfflineMutation } from "./client";

/** MMKV stand-in: survives "restarts" because each test reuses the same instance. */
function memoryStorage(): KeyValueStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

/** What the app does on launch: a fresh client restored from storage. */
async function launch(storage: KeyValueStorage, register: (client: QueryClient) => void) {
  const { queryClient, persistOptions } = createOfflineClient(storage);
  register(queryClient);
  await persistQueryClientRestore({ queryClient, ...persistOptions });
  queryClient.mount();
  return { queryClient, save: () => persistQueryClientSave({ queryClient, ...persistOptions }) };
}

const SAVE_NOTE = ["notes", "save"];

afterEach(() => onlineManager.setOnline(true));

describe("offline client", () => {
  it("renders previously loaded data after a restart with no network", async () => {
    const storage = memoryStorage();
    const first = await launch(storage, () => {});
    await first.queryClient.fetchQuery({ queryKey: ["recipe", 1], queryFn: () => "Borscht" });
    await first.save();

    onlineManager.setOnline(false);
    const queryFn = vi.fn(async () => "from network");
    const second = await launch(storage, () => {});
    const observer = new QueryObserver(second.queryClient, { queryKey: ["recipe", 1], queryFn });

    expect(observer.getCurrentResult().data).toBe("Borscht");
    expect(queryFn).not.toHaveBeenCalled();
  });

  it("queues a mutation made offline, keeps it across a restart and replays it when online", async () => {
    const storage = memoryStorage();
    onlineManager.setOnline(false);

    const notSent = vi.fn(async (_: string) => "never");
    const first = await launch(storage, (client) =>
      registerOfflineMutation(client, SAVE_NOTE, { mutationFn: notSent }),
    );
    void new MutationObserver<string, Error, string>(first.queryClient, {
      mutationKey: SAVE_NOTE,
    }).mutate("buy dill");
    await vi.waitFor(() => expect(first.queryClient.isMutating()).toBe(1));
    await first.save();
    expect(notSent).not.toHaveBeenCalled();

    const sent = vi.fn(async (note: string) => `saved ${note}`);
    const second = await launch(storage, (client) =>
      registerOfflineMutation(client, SAVE_NOTE, { mutationFn: sent }),
    );
    expect(second.queryClient.isMutating()).toBe(1);

    onlineManager.setOnline(true);
    await second.queryClient.resumePausedMutations();

    expect(sent).toHaveBeenCalledOnce();
    expect(sent.mock.calls[0]?.[0]).toBe("buy dill");
    await vi.waitFor(() => expect(second.queryClient.isMutating()).toBe(0));
  });

  it("replays queued mutations of one kind in the order they were made", async () => {
    const storage = memoryStorage();
    onlineManager.setOnline(false);
    const order: string[] = [];
    const app = await launch(storage, (client) =>
      registerOfflineMutation(client, SAVE_NOTE, {
        mutationFn: async (note: string) => void order.push(note),
      }),
    );
    for (const note of ["a", "b", "c"]) {
      void new MutationObserver<void, Error, string>(app.queryClient, {
        mutationKey: SAVE_NOTE,
      }).mutate(note);
    }
    await vi.waitFor(() => expect(app.queryClient.isMutating()).toBe(3));

    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(order).toEqual(["a", "b", "c"]));
  });

  it("replays mutations of different kinds that share a scope in the order they were made", async () => {
    const storage = memoryStorage();
    onlineManager.setOnline(false);
    const order: string[] = [];
    const ADD = ["notes", "add"];
    const EDIT = ["notes", "edit"];
    const app = await launch(storage, (client) => {
      registerOfflineMutation(client, ADD, {
        scope: "notes",
        mutationFn: async (note: string) => {
          // Slower than the edit: without a shared scope the edit would land first.
          await new Promise((resolve) => setTimeout(resolve, 20));
          order.push(`add ${note}`);
        },
      });
      registerOfflineMutation(client, EDIT, {
        scope: "notes",
        mutationFn: async (note: string) => void order.push(`edit ${note}`),
      });
    });
    const run = (key: string[], note: string) =>
      void new MutationObserver<void, Error, string>(app.queryClient, { mutationKey: key }).mutate(
        note,
      );
    run(ADD, "a");
    run(EDIT, "a");
    await vi.waitFor(() => expect(app.queryClient.isMutating()).toBe(2));

    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(order).toEqual(["add a", "edit a"]));
  });
});

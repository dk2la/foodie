import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { TimerActivityProps } from "./timer-live-activity";

/**
 * The Live Activity layout is turned into a string by babel-preset-expo and run inside the iOS
 * widget extension, where only @expo/ui components exist as globals. This compiles it the way
 * Metro does for iOS and runs that string with stand-ins, so a layout that reaches for anything
 * outside itself fails here instead of on a phone.
 */
const appDir = path.resolve(__dirname, "../..");
const require = createRequire(path.join(appDir, "package.json"));
const babel = require("@babel/core") as {
  transformFileSync: (file: string, options: object) => { code: string } | null;
};

type Node = { type: string; props: Record<string, unknown> };
type Layout = (props: TimerActivityProps, env: object) => Record<string, unknown>;

function compiledLayout(): { name: string; layout: string } {
  const file = path.join(appDir, "src/lib/timer-activity-layout.ios.tsx");
  const code = babel.transformFileSync(file, {
    cwd: appDir,
    root: appDir,
    filename: file,
    caller: { name: "metro", bundler: "metro", platform: "ios", isDev: false },
  })?.code;
  let captured: { name: string; layout: string } | undefined;
  const fakeRequire = (id: string) =>
    id === "expo-widgets"
      ? {
          createLiveActivity: (name: string, layout: string) => {
            captured = { name, layout };
            return {};
          },
        }
      : {};
  new Function("require", "exports", code ?? "")(fakeRequire, {});
  if (!captured) throw new Error("createLiveActivity was not called");
  return captured;
}

/** Runs the layout string the way the widget runtime does, with only its globals defined. */
function run(layout: string, props: TimerActivityProps, env: object) {
  const jsx = (type: string, props: Record<string, unknown>): Node => ({ type, props });
  const component = (name: string) => name;
  const modifier =
    (name: string) =>
    (...args: unknown[]) => ({ name, args });
  const globals: Record<string, unknown> = {
    _jsx: jsx,
    _jsxs: jsx,
    ...Object.fromEntries(
      ["Text", "HStack", "VStack", "Spacer", "Image"].map((n) => [n, component(n)]),
    ),
    ...Object.fromEntries(
      [
        "bold",
        "font",
        "foregroundStyle",
        "frame",
        "lineLimit",
        "monospacedDigit",
        "multilineTextAlignment",
        "padding",
      ].map((n) => [n, modifier(n)]),
    ),
  };
  const fn = new Function(...Object.keys(globals), `return (${layout});`)(
    ...Object.values(globals),
  ) as Layout;
  return fn(props, env);
}

const props: TimerActivityProps = {
  timers: [
    { id: "a", title: "Soup", step: "Step 2", from: 1_000, to: 61_000, paused: false },
    { id: "b", title: "Cake", step: "Step 5", from: 1_000, to: 31_000, paused: true },
  ],
  more: "+1 more",
  pausedLabel: "Paused",
  timeUpLabel: "Time's up",
};

function texts(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!node || typeof node !== "object") return [];
  const n = node as Node;
  return [...(n.type === "Text" ? [n] : []), ...texts(n.props?.children)];
}

describe("Step Timers Live Activity layout", () => {
  it("is registered under the name the follower uses", () => {
    expect(compiledLayout().name).toBe("StepTimers");
  });

  it("runs on its own and shows native countdowns for every timer", () => {
    const layout = run(compiledLayout().layout, props, { colorScheme: "dark" });
    expect(Object.keys(layout)).toEqual(
      expect.arrayContaining(["banner", "compactLeading", "compactTrailing", "minimal"]),
    );
    const countdowns = texts(layout.banner).filter((t) => t.props.timerInterval);
    expect(countdowns.map((t) => t.props.timerInterval)).toEqual([
      { lower: new Date(1_000), upper: new Date(61_000) },
      { lower: new Date(1_000), upper: new Date(31_000) },
    ]);
    expect(countdowns[1]?.props.pauseTime).toEqual(new Date(1_000));
    expect(texts(layout.banner).map((t) => t.props.children)).toContain("+1 more");
  });

  it("says time's up once stale or empty", () => {
    const { layout } = compiledLayout();
    const cases: [TimerActivityProps, object][] = [
      [props, { colorScheme: "light", isStale: true }],
      [{ ...props, timers: [], more: null }, { colorScheme: "light" }],
    ];
    for (const [p, env] of cases) {
      const banner = texts(run(layout, p, env).banner);
      expect(banner.map((t) => t.props.children)).toEqual(["Time's up"]);
    }
  });
});

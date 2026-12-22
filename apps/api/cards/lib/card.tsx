/**
 * Card lifecycle: mountCard() connects to the chat app, waits for the tool's
 * result and renders the view with it. useCard() gives any component the
 * refresh function and connection info; useAction() runs a button's work.
 */

import { createContext, render, type ComponentChildren, type ComponentType } from "preact";
import { useCallback, useContext, useEffect, useRef, useState } from "preact/hooks";
import {
  callTool,
  callToolRaw,
  can,
  connect,
  readInfo,
  readResult,
  type CardInfo,
  type HostContext,
  type ToolResult,
} from "./host.js";
import { Button, Card, Message, Skeleton } from "./ui.js";

export interface CardProps<T, A = Record<string, unknown>> {
  data: T;
  /** The arguments the tool was called with. */
  input: A;
}

interface CardApi extends CardInfo {
  /** Run the card's tool again and show the new data. Rejects if it fails. */
  refresh(): Promise<void>;
  /** Show something else in place of the whole card, or null to return to it. What is under it keeps its state. */
  cover(node: ComponentChildren | null): void;
  locale: string | undefined;
  timeZone: string | undefined;
}

const Ctx = createContext<CardApi>({
  canWrite: false,
  canWriteTeam: false,
  appUrl: null,
  at: null,
  refresh: async () => {},
  cover: () => {},
  locale: undefined,
  timeZone: undefined,
});

export const useCard = (): CardApi => useContext(Ctx);

/** A reopened chat replays the old result; older than this, fetch it again. */
const STALE_MS = 5 * 60 * 1000;

export interface MountOptions {
  /** The tool this card shows, called again by refresh(). */
  tool: string;
  /** Refetch when a reopened chat replays an old result. Turn off for tools that aren't cheap, read-only calls. */
  refreshWhenOld?: boolean;
}

export function mountCard<T, A = Record<string, unknown>>(
  View: ComponentType<CardProps<T, A>>,
  { tool, refreshWhenOld = true }: MountOptions,
): void {
  function Root() {
    const [input, setInput] = useState<Record<string, unknown>>({});
    const [result, setResult] = useState<ToolResult | null>(null);
    const [cancelled, setCancelled] = useState(false);
    const [ctx, setCtx] = useState<HostContext>({});
    const [cover, setCover] = useState<ComponentChildren | null>(null);
    const inputRef = useRef(input);
    inputRef.current = input;

    const refresh = useCallback(async () => {
      const next = await callToolRaw(tool, inputRef.current);
      readResult(next);
      setResult(next);
    }, []);

    useEffect(() => {
      void connect({
        onInput: (args) => {
          inputRef.current = args;
          setInput(args);
        },
        onResult: (r) => {
          setResult(r);
          const { at } = readInfo(r);
          if (refreshWhenOld && !r.isError && at !== null && Date.now() - at > STALE_MS && can.callTools()) {
            refresh().catch(() => {});
          }
        },
        onCancelled: () => setCancelled(true),
        onContext: setCtx,
      });
    }, [refresh]);

    if (!result) {
      return (
        <Card>
          {cancelled ? <Message>This was stopped before it finished.</Message> : <Skeleton />}
        </Card>
      );
    }
    let data: T;
    try {
      data = readResult<T>(result);
    } catch (err) {
      return (
        <Card>
          <Message tone="peach">{(err as Error).message}</Message>
        </Card>
      );
    }
    const api: CardApi = { ...readInfo(result), refresh, cover: setCover, locale: ctx.locale, timeZone: ctx.timeZone };
    return (
      <Ctx.Provider value={api}>
        <div hidden={cover !== null}>
          <View data={data} input={input as A} />
        </div>
        {cover}
      </Ctx.Provider>
    );
  }
  render(<Root />, document.getElementById("card")!);
}

export interface Action<A extends unknown[]> {
  run(...args: A): Promise<boolean>;
  busy: boolean;
  done: boolean;
  error: string | null;
  reset(): void;
}

/**
 * One button's work, with its busy, done and error states. A second click
 * while it runs is ignored. run() resolves to whether it worked.
 */
export function useAction<A extends unknown[]>(work: (...args: A) => Promise<unknown>): Action<A> {
  const [state, setState] = useState<{ busy: boolean; done: boolean; error: string | null }>({
    busy: false,
    done: false,
    error: null,
  });
  const running = useRef(false);
  const run = async (...args: A) => {
    if (running.current) return false;
    running.current = true;
    setState({ busy: true, done: false, error: null });
    try {
      await work(...args);
      setState({ busy: false, done: true, error: null });
      return true;
    } catch (err) {
      setState({ busy: false, done: false, error: (err as Error).message || "Something went wrong. Try again." });
      return false;
    } finally {
      running.current = false;
    }
  };
  return { ...state, run, reset: () => setState({ busy: false, done: false, error: null }) };
}

/**
 * Another read tool's result inside this card: skeleton, then the data, or
 * the error with Try again. Used for a detail view that opens in place.
 */
export function ToolView<T>({ tool, args, children }: {
  tool: string;
  args?: Record<string, unknown>;
  children: (data: T, reload: () => void) => ComponentChildren;
}) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(args ?? {});
  useEffect(() => {
    let current = true;
    callTool<T>(tool, args).then(
      (data) => current && setState({ data }),
      (err: Error) => current && setState({ error: err.message }),
    );
    return () => {
      current = false;
      setState({});
    };
  }, [tool, key, attempt]);
  const reload = () => setAttempt((n) => n + 1);
  if (state.error !== undefined) {
    return (
      <>
        <Message tone="peach">{state.error}</Message>
        <div>
          <Button kind="secondary" size="sm" onClick={reload}>Try again</Button>
        </div>
      </>
    );
  }
  if (state.data === undefined) return <Skeleton />;
  return <>{children(state.data, reload)}</>;
}

/** Views stacked inside one card: open(view) goes in, back() returns to the one before. */
export function useViews<V>(first: V): { view: V; depth: number; open(view: V): void; back(): void } {
  const [stack, setStack] = useState<V[]>([first]);
  return {
    view: stack[stack.length - 1]!,
    depth: stack.length - 1,
    open: (view) => setStack((s) => [...s, view]),
    back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
  };
}

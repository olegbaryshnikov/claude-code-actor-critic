declare module "claude-code" {
  export type Api = {
    command: { register(value: { name: string; description: string; argumentHint?: string }): Promise<void> };
    env: { get(name: string): Promise<string | undefined> };
    plugin: { root: string };
    process: {
      run(argv: string[], options: { cwd: string; stdin: string; env?: Record<string, string>; timeoutMs: number }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
    };
    session: { cwd(): Promise<string>; id(): Promise<string> };
    ui: { ask(question: string): Promise<string>; log(text: string): void };
  };
  type Next<E> = (event: E) => Promise<unknown>;
  type SessionStart = { isInteractive?: boolean; cwd?: string; surface?: string };
  type CommandRun = { args?: string; command: string };
  type PromptSubmit = { command?: boolean; text?: string; context?: string[] };
  type Stop = { session_id: string; cwd: string; last_assistant_message?: string };
  type Hook<E> = (api: Api, event: E, next: Next<E>) => unknown | Promise<unknown>;
  export type Register = (on: {
    (event: "session.start", hook: Hook<SessionStart>): void;
    (event: "command.run", filter: { command: string }, hook: Hook<CommandRun>): void;
    (event: "prompt.submit", hook: Hook<PromptSubmit>): void;
    (event: "classic.Stop", hook: Hook<Stop>): void;
  }) => void;
}

declare module "claude-code/testing" {
  import type { Register } from "claude-code";
  type Engine = {
    session: { start(input: { surface: string; isInteractive: boolean; cwd: string }): Promise<unknown>; cwd(): Promise<string>; id(): Promise<string> };
    command: { run(input: { command: string; args?: string }): Promise<{ text?: string; isTextDisplayOnly?: boolean }> };
    prompt: { submit(input: { text: string; context?: string[] }): Promise<{ text?: string; context?: string[] }> };
    classic: { Stop(input: { session_id: string; cwd: string; last_assistant_message?: string }): Promise<unknown> };
  };
  type TestEvent = {
    argv: [string, string, ...string[]];
    init: { stdin: string; env: Record<string, string | undefined> };
    tool: string;
    questions: [{ question: string }, ...Array<{ question: string }>];
    text: string;
    context: string[];
  };
  type On = (event: string, hook: (api: unknown, event: TestEvent) => unknown) => void;
  type Expectation = { toBe(expected: unknown): void; toEqual(expected: unknown): void; toContain(expected: unknown): void };
  export const expect: (value: unknown) => Expectation;
  export const test: (name: string, body: (api: Engine, on: On) => void | Promise<void>) => void;
}

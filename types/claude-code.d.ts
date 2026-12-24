/** The part of Claude Code's mods API that this plugin uses. Full types: `anthropics/claude-code/mods/types`. */
declare module "claude-code" {
	export interface Timer {
		cancel(): void;
	}
	export interface Element {
		readonly type: string;
	}
	export interface Api {
		readonly clock: { every(ms: number, run: () => void | Promise<void>): Timer };
		readonly command: {
			register(command: {
				readonly name: string;
				readonly description: string;
				readonly argumentHint: string;
				readonly immediate?: true;
			}): Promise<unknown>;
		};
		readonly fs: { read(path: string): Promise<string> };
		readonly plugin: { readonly root: string };
		readonly process: {
			run(
				argv: readonly string[],
				options: { readonly cwd: string; readonly stdin: string; readonly timeoutMs: number },
			): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }>;
		};
		readonly session: { cwd(): Promise<string>; id(): Promise<string> };
		readonly ui: {
			ask(question: string): Promise<string>;
			invalidate(event: "ui.render"): void;
			log(text: string): void;
			resolve(event: RenderEvent): { Box(props: Readonly<Record<string, unknown>>): Element };
			status(text: string | undefined): void;
		};
	}

	export interface CommandEvent {
		readonly args?: string;
	}
	export interface PromptEvent {
		readonly text: string;
		readonly command?: unknown;
	}
	export interface RenderEvent {
		readonly component: string;
		readonly surface: string;
	}
	export interface SessionEvent {
		readonly isInteractive?: boolean;
	}
	export interface StopEvent {
		readonly session_id: string;
	}
	export interface TurnEvent {
		readonly agentId?: string;
		readonly reason: "answer" | "aborted" | "refusal" | "error";
	}

	export type Hook<E> = (
		$: Api,
		event: E,
		next: (event: E) => Promise<unknown>,
	) => unknown | Promise<unknown>;

	export interface On {
		(event: "session.start", hook: Hook<SessionEvent>): void;
		(event: "command.run", filter: { readonly command: string }, hook: Hook<CommandEvent>): void;
		(event: "prompt.submit", hook: Hook<PromptEvent>): void;
		(event: "classic.Stop", hook: Hook<StopEvent>): void;
		(event: "turn.complete", hook: Hook<TurnEvent>): void;
		(event: "ui.render", filter: { readonly component: string }, hook: Hook<RenderEvent>): void;
	}
}

declare module "claude-code/testing" {
	interface Engine {
		readonly session: {
			start(event: {
				readonly surface: string;
				readonly isInteractive: boolean;
				readonly cwd: string;
			}): Promise<unknown>;
		};
		readonly command: {
			run(event: { readonly command: string; readonly args?: string }): Promise<{
				readonly text?: string;
				readonly isTextDisplayOnly?: boolean;
			}>;
		};
		readonly prompt: {
			submit(event: { readonly text: string }): Promise<{
				readonly text?: string;
				readonly drop?: string;
			}>;
		};
		readonly classic: { Stop(event: { readonly session_id: string }): Promise<unknown> };
		readonly turn: {
			complete(event: Readonly<Record<string, unknown>>): Promise<unknown>;
		};
		readonly ui: {
			mount(site: Readonly<Record<string, unknown>>): Promise<{ keepsBeneath(): Promise<boolean> }>;
		};
	}
	interface StubEvent {
		readonly argv: readonly string[];
		readonly init: { readonly stdin: string };
		readonly path: string;
		readonly text: string;
		readonly questions: readonly { readonly question: string }[];
	}
	type Stub = (event: string, answer: ($: unknown, event: StubEvent) => unknown) => void;
	interface Expectation {
		toBe(expected: unknown): void;
		toEqual(expected: unknown): void;
		toContain(expected: unknown): void;
	}
	export const expect: (value: unknown) => Expectation;
	export const mock: { clock(on: Stub): { advance(ms: number): Promise<void> } };
	export const test: (name: string, body: ($: Engine, on: Stub) => Promise<void>) => void;
}

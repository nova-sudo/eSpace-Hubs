import type { SpecEnvironment } from "./types.js";

export const ENVIRONMENT_PROVIDERS: readonly SpecEnvironment["provider"][];
export const MAX_ENVIRONMENTS: number;
export function parseRunbookUrl(
  url: unknown,
): { provider: "github" | "gitlab"; repo: string; ref: string; path: string } | null;
export function environmentName(env: Partial<SpecEnvironment>): string;
export function environmentNames(envs: unknown): string[];
export function environmentGap(env: Partial<SpecEnvironment>): string | null;
export function validateEnvironments(raw: unknown, errors: string[]): SpecEnvironment[];

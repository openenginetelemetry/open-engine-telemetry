// Types for oet.mjs.
export const VERSION: string;
export const BLE: { service: string; control: string; live: string; playback: string };
export const Op: { Describe: 1; List: 2; DescribeLog: 3; Play: 4; Stop: 5 };
export const Result: { Done: 0; BadCommand: 1; NoSuchLog: 2; Busy: 3; Failed: 4 };

export interface Channel {
  id: string;
  unit: string;
  /** How a Bluetooth frame packs it. */
  type?: string;
  scale?: number;
  offset?: number;
  name?: string;
  position?: string;
  source?: string;
  /** Names for whole-number values: { "0": "off", "1": "warming up" }. */
  states?: Record<string, string>;
  /** The ends of a gauge. A reading can be beyond them. */
  min?: number;
  max?: number;
  ext?: Record<string, unknown>;
}
export interface Calculated extends Channel {
  from: string;
  points: [number, number][];
  outside?: 'clamp';
}
export interface Stream {
  id: number;
  name?: string;
  everyMs?: number;
  /** After this long without a sample, its last readings are no longer current. */
  staleMs?: number;
  channels: Channel[];
}
export interface Description {
  oet: string;
  /** Another every time the device starts. 0.2 had none. */
  run?: number | string;
  /** The registry revision its names come from. */
  registry?: number;
  layout?: number;
  device?: { make?: string; model?: string; hardware?: string; firmware?: string; serial?: string };
  simulated?: boolean;
  requires?: string[];
  streams: Stream[];
  calculated?: Calculated[];
  ext?: Record<string, unknown>;
}
export interface Part {
  description: Description;
  streams: Map<number, { timeMs: number[]; columns: Record<string, (number | null)[]> }>;
  /** One with durationMs lasted from t to t + durationMs. */
  events: { t: number; type: string; durationMs?: number; text?: string; [key: string]: unknown }[];
  clock: { t: number; utc: string; estimated?: boolean } | null;
  /** What the car was; setupAt adds what changed during the run. */
  setup: Record<string, unknown> | null;
  changes: { t: number; [section: string]: unknown }[];
}
export interface Log {
  parts: Part[];
  /** The latest. */
  setup: Record<string, unknown> | null;
  info: { id?: string; title?: string; app?: string } | null;
  records: Record<string, unknown>[];
  skipped: number;
  /** Why any stretch of it couldn't be read. */
  unread: string[];
}

export function canRead(description: Description): boolean;
/** The bytes one sample takes, without the frame's header. */
export function sampleBytes(stream: Stream): number;
export function decodeFrame(description: Description, bytes: Uint8Array): { stream: number; seq: number; timeMs: number; values: (number | null)[] }[] | null;
export function encodeFrames(description: Description, streamId: number, samples: { seq: number; timeMs: number; values: (number | null)[] }[], payload: number): Uint8Array[];
export function command(op: number, options?: { log?: number; from?: number }): Uint8Array;
export function decodeNote(bytes: Uint8Array): { op: number; result: number } | null;
export function documentChunks(op: number, doc: unknown, payload: number, from?: number): Uint8Array[];
export class DocumentReader {
  constructor(op: number);
  readonly next: number;
  chunk(bytes: Uint8Array): unknown;
}
export function calculate(c: Calculated, x: number | null | undefined): number | null;

export class LogReader {
  readonly logs: Log[];
  readonly log: Log;
  line(text: string): void;
}
export function readLogs(text: string): Log[];
export function readLog(text: string): Log;
export function line(sample: { stream: number; timeMs: number; values: (number | null)[] }): string;
export function checked(text: string): string;
export function unchecked(text: string): { text: string; sum: boolean | null };
export function setupAt(part: Part, timeMs?: number): Record<string, unknown> | null;
export function staleAfter(stream: Stream): number | null;
export function beyond(setup: Record<string, unknown> | null, id: string, value: number | null | undefined, rpm?: number | null): 'below' | 'above' | null;
export function baseId(id: string): string;
export function channel(part: Part, id: string): { timeMs: number[]; values: (number | null)[] } | null;
export function realTime(part: Part, timeMs: number): Date | null;
/** What's wrong with a line that passes its schema, given registry.json; empty when nothing is. */
export function problems(doc: Record<string, unknown>, registry: Record<string, unknown>, later?: boolean): string[];

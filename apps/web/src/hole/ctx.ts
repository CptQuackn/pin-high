/*
 * The hole screen's shared context. mountHole() builds the core (options, hole, state, engine bindings), then each
 * module's initX(hs) adds what the others need. Modules read each other only through `hs`, at call time, so the
 * order of initialisation matters only for code that runs while a module is being built.
 */
import type * as THREE from 'three';
import {
  V3,
  type Analysis,
  type Hand,
  type Hole,
  type Landing,
  type Outcome,
  type Point,
  type Selection,
  type ShotGeom,
} from '@pin-high/engine';
import type { HoleOptions } from './index';
import type { Shot } from '../rounds';

export type Phase = 'aim' | 'flight' | 'done';

/** Flight and roll of one shot, as planned before it is animated. */
export interface FlightParams {
  /** Sideways bow of the flight (m), signed. */
  bulge: number;
  /** Apex height (m). */
  H: number;
  /** Launch slope and landing slope. */
  m0: number;
  m1: number;
  /** Ground distance from the tee to the landing spot (m). */
  R: number;
}

/** A flight from the tee to a landing spot. */
export interface FlightPath extends FlightParams {
  /** Tee. */
  S0: Point;
  L: Landing;
}

export interface Anim extends FlightPath {
  /** Flight time (s). */
  Tf: number;
  /** Roll path as flat x,z pairs. */
  rec: number[];
  /** Trail points already drawn. */
  last: number;
  /** First bounce height (m). */
  h0: number;
  /** performance.now() at the strike. */
  t0: number;
  landed?: boolean;
  cupped?: boolean;
}

export interface HoleResultState {
  res: Analysis;
  cost: number;
  total: number;
}

export interface HoleState {
  club: number;
  spin: number;
  shape: number;
  aim: Point;
  phase: Phase;
  slope: boolean;
  acc: boolean;
  heat: Analysis['heat'] | null;
  showHeat: boolean;
  practice: boolean;
  anim: Anim | null;
  outcome: Outcome | null;
  result: HoleResultState | null;
  /** The best-shot analysis running for the shot taken. */
  job: AnalysisJob | null;
  /** The selection and aim of the shot taken (set at the strike). */
  sel?: Shot['sel'];
  aimShot?: Point;
}

/** A running analysis: in a worker, or stepped on the main thread (gen) where workers are unavailable. */
export interface AnalysisJob {
  gen?: Generator<number, Analysis, void>;
  cancel(): void;
}

/** Everything mountHole() sets up before the modules. */
export interface Core {
  opts: HoleOptions;
  root: HTMLElement;
  /** Teardown callbacks, run by destroy(). */
  offs: (() => void)[];
  /** addEventListener, removed again by destroy(). */
  on(t: EventTarget, ev: string, fn: (e: Event) => void, o?: AddEventListenerOptions | boolean): void;
  alive: boolean;
  H: Hole;
  HAND: Hand;
  state: HoleState;
  /** Practice mode: replayable, shows the best shot. */
  custom: boolean;
  dateLabel: string;
  geom(sel: Selection, aim: Point): ShotGeom;
  /**
   * Practice only: the aim readouts (swing %, landing ring, aim line, club fit, default club) include the wind.
   * In scored rounds they are drawn as if there were no wind, so reading the wind is the player's job.
   */
  assist: boolean;
  /** The geometry the aim readouts draw: geom() with assist, the same shot in still air without. */
  viewGeom(sel: Selection, aim: Point): ShotGeom;
  outcomeAt(sel: Selection, L: Landing, rec: number[]): Outcome;
  evOf(o: Outcome): number;
  analyze(sel: Selection, aim: Point): Generator<number, Analysis, void>;
}

export interface SceneApi {
  cv: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  cam: THREE.PerspectiveCamera;
  /** Drawn surface height (vertically exaggerated). */
  yTop(x: number, z: number): number;
  canvas2: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  topMesh: THREE.Mesh;
  HZ: { update(now: number): void };
  GRASS: { update(now: number): void };
  WFX: { update(dt: number, t: number): void };
  /** Flag flutter, called every frame. */
  flagUpd: (now: number) => void;
  /** Last frame time the wind ribbons were stepped. */
  wfxT: number;
  aimG: THREE.Group;
  aimMat: THREE.MeshBasicMaterial;
  ellGeo: THREE.BufferGeometry;
  ellMat: THREE.LineBasicMaterial;
  ell: THREE.LineLoop;
  ellFillGeo: THREE.BufferGeometry;
  ellFill: THREE.Mesh;
  trailMat: THREE.LineBasicMaterial;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshLambertMaterial>;
  bshadow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  trGeo: THREE.BufferGeometry;
  trail: THREE.Line;
}

export interface SurfaceApi {
  /** Colour ramp for slope steepness (0..1): [r, g, b] in 0..255 and an opacity. */
  slopeTint(t: number): [number, number, number, number];
  /** Grid spacing of the slope lines (m). */
  GSP: number;
  /** Repaints the green texture (slope tint, grid, heat map). */
  paint(): void;
}

export interface CamState {
  az: number;
  pol: number;
  zoom: number;
  azT: number;
  polT: number;
  zoomT: number;
}

export interface CameraApi {
  cs: CamState;
  resize(): void;
  updCam(): void;
}

export interface AimApi {
  setAim(x: number, z: number): void;
  aimLine: THREE.Mesh;
  updAimRib(): void;
  /** Redraws the readouts, spread ellipse and aim line for the current selection. */
  refresh(): void;
  accentSync(): void;
}

export interface Sfx {
  readonly on: boolean;
  set(v: boolean): void;
  unlock(): void;
  strike(): void;
  land(sand: boolean): void;
  splash(): void;
  cup(): void;
  tick(u: number): void;
  reveal(cls: number, top: boolean): void;
}

export interface ShotApi {
  hopOffset(t: number, h0: number): number;
  flightParams(sel: Selection, g: ShotGeom, L: Landing, S0: Point): FlightParams;
  flLine: THREE.Line;
  landMark: THREE.Mesh;
  flightAt(a: FlightPath, t: number): { x: number; y: number; z: number };
  cometAt(a: Anim, t: number): void;
  cometOff(): void;
  sparkAt(x: number, y: number, z: number, hex: number, n: number, speed: number): void;
  fxUpdate(dt: number, now: number): void;
  impactFx(a: Anim): void;
  buzz(p: number | number[]): void;
  SFX: Sfx;
  hideBest(): void;
  replayShot(sel: Shot['sel'], aim: Point, zs: { g1: number; g2: number }): void;
  beginResultUI(): void;
  finishAnalysis(res: Analysis): void;
  showOutcome(): void;
  /** Bumped to cancel a running score count-up. */
  revealTok: number;
}

export interface LoopApi {
  /** Starts the analysis of a shot; its result goes to finishAnalysis once the ball has stopped. */
  startJob(sel: Selection, aim: Point): void;
  /** Steps a main-thread analysis (worker fallback) within a frame budget. */
  stepJob(): void;
  animBall(now: number): void;
  /** A finished analysis waiting for the ball to stop. */
  pendingRes: Analysis | null;
}

export interface FlowApi {
  frame(now: number): void;
}

export interface AfterApi {
  toast(m: string): void;
  toastT: ReturnType<typeof setTimeout> | 0;
}

export type HoleCtx = Core & SceneApi & SurfaceApi & CameraApi & AimApi & ShotApi & LoopApi & FlowApi & AfterApi;

/** Element by id from the hole screen's markup (body.html); every id used here exists there. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Rules the hole screen plays (V2 plus simulated putting). */
export const RULES = V3;
/** Vertical exaggeration of the green, island slab thickness (m), roll playback speed (legacy view constants). */
export const VE = 5,
  TH = 0.48,
  PB = 2.6;
export const TAU = Math.PI * 2;
/** Points on the spread ellipse, and in the roll trail buffer. */
export const ELL = 72,
  TR = 1600;
/** Swing range of the rules. */
export const MAXSW = RULES.maxSwing,
  MINSW = RULES.minSwing;

/** A geometry attribute's backing array (every attribute in the hole screen is a Float32 buffer). */
export function buf(g: THREE.BufferGeometry, name = 'position'): Float32Array {
  return (g.getAttribute(name) as THREE.BufferAttribute).array as Float32Array;
}
/** Marks a geometry attribute for re-upload. */
export function touch(g: THREE.BufferGeometry, name = 'position'): void {
  (g.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
}

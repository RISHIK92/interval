import { Composition, staticFile } from "remotion";
import type { CalculateMetadataFunction } from "remotion";
import type { GeometryClip, Learner, Timing } from "@interval/video-core";
import { Explainer } from "./Explainer";
import { buildEngine } from "./engine";

export type ExplainerProps = {
  // Either the spec inline, or a path under public/ (e.g. "specs/load-balancer.json").
  spec?: unknown;
  specPath?: string;
  learner: Learner;
  // Manim clips under public/, keyed by beat id or scene name; loaded into `clips`.
  clipPaths?: Record<string, string>;
  clips?: Record<string, GeometryClip>;
  // Voiced timing (inline, or a path under public/) replaces estimateTiming; audio is one file per beat id under public/.
  timing?: Timing;
  timingPath?: string;
  audio?: Record<string, string>;
};

const FPS = 30;

const calculateMetadata: CalculateMetadataFunction<ExplainerProps> = async ({ props }) => {
  let spec = props.spec;
  if (spec === undefined && props.specPath) {
    const res = await fetch(staticFile(props.specPath));
    if (!res.ok) throw new Error(`cannot load spec ${props.specPath}: ${res.status}`);
    spec = await res.json();
  }
  const clips: Record<string, GeometryClip> = { ...props.clips };
  for (const [key, path] of Object.entries(props.clipPaths ?? {})) {
    const res = await fetch(staticFile(path));
    if (!res.ok) throw new Error(`cannot load clip ${path}: ${res.status}`);
    clips[key] = (await res.json()) as GeometryClip;
  }
  let timing = props.timing;
  if (timing === undefined && props.timingPath) {
    const res = await fetch(staticFile(props.timingPath));
    if (!res.ok) throw new Error(`cannot load timing ${props.timingPath}: ${res.status}`);
    timing = (await res.json()) as Timing;
  }
  const engine = buildEngine(spec, props.learner, clips, timing);
  const first = engine.frameAt(0);
  return {
    props: { ...props, spec, specPath: undefined, clips, timing, timingPath: undefined, clipPaths: undefined },
    durationInFrames: Math.max(1, Math.ceil(engine.total * FPS)),
    fps: FPS,
    width: first.width,
    height: first.height,
  };
};

const defaultLearner = { level: "core", mastered: [], due: [], missed: [], tech: [], domain: "general", language: "en" } as unknown as Learner;

export const Root = () => (
  <Composition
    id="Explainer"
    component={Explainer}
    durationInFrames={FPS}
    fps={FPS}
    width={1920}
    height={1080}
    defaultProps={{ specPath: "specs/load-balancer.json", learner: defaultLearner } as ExplainerProps}
    calculateMetadata={calculateMetadata}
  />
);

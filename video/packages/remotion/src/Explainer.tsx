import { useEffect, useMemo, useState } from "react";
import { AbsoluteFill, Audio, Sequence, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { DisplayListSvg, fontFaceCss } from "@interval/video-render-web";
import { buildEngine } from "./engine";
import type { ExplainerProps } from "./Root";

// Fonts from public/fonts, held back with delayRender until every face has loaded.
function useFonts() {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    const faces: [string, string, string][] = [
      ["Outfit", "outfit-latin-wght-normal.woff2", "100 900"],
      ["JetBrains Mono", "jetbrains-mono-latin-wght-normal.woff2", "100 800"],
      ["Kalam", "kalam-400.woff2", "400"],
      ["Kalam", "kalam-700.woff2", "700"],
    ];
    Promise.all(
      faces.map(async ([family, file, weight]) => {
        const f = new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, { weight });
        document.fonts.add(await f.load());
      }),
    )
      .then(() => continueRender(handle))
      .catch((e) => cancelRender(e));
  }, [handle]);
}

export const Explainer: React.FC<ExplainerProps> = ({ spec, learner, clips, timing, audio }) => {
  useFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // personalize -> estimateTiming are per-video; memoised so frames only pay for frame().
  const engine = useMemo(() => buildEngine(spec, learner, clips, timing), [spec, learner, clips, timing]);
  const list = engine.frameAt(frame / fps);
  return (
    <AbsoluteFill style={{ background: list.background }}>
      <DisplayListSvg list={list} />
      {audio
        ? engine.timing.beats.map((b) =>
            audio[b.id] ? (
              <Sequence key={b.id} from={Math.round(b.start * fps)} layout="none">
                <Audio src={staticFile(audio[b.id]!)} />
              </Sequence>
            ) : null,
          )
        : null}
    </AbsoluteFill>
  );
};

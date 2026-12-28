import React from "react";
import { Sequence } from "remotion";
import { Act1PromptUI } from "./scenes/Act1PromptUI";
import { Act2ThinkingPublish } from "./scenes/Act2ThinkingPublish";
import {
  Shot10NoLoginTimer,
  Shot11NineFormats,
  Shot12RichContentJavanese,
  Shot13RapidEscalation,
  Shot14AIGradingReview,
  Shot15LiveMonitoringBurst,
  Shot16ProPunchline,
} from "./scenes/Act3FeaturesMontage";
import { OutroLockup } from "./scenes/OutroLockup";

export const UlangankuPromo: React.FC = () => {
  return (
    <>
      <Sequence from={0} durationInFrames={495} name="Act 1 - Prompt & MCP UI">
        <Act1PromptUI />
      </Sequence>
      <Sequence
        from={488}
        durationInFrames={176}
        name="Act 2 - Thinking & Publish"
      >
        <Act2ThinkingPublish />
      </Sequence>
      <Sequence
        from={664}
        durationInFrames={135}
        name="Shot 10 - Tanpa Login & Timer"
      >
        <Shot10NoLoginTimer />
      </Sequence>
      <Sequence
        from={799}
        durationInFrames={76}
        name="Shot 11 - 9 Format Jawaban"
      >
        <Shot11NineFormats />
      </Sequence>
      <Sequence
        from={875}
        durationInFrames={119}
        name="Shot 12 - Pecahan, Tabel & Aksara Jawa"
      >
        <Shot12RichContentJavanese />
      </Sequence>
      <Sequence
        from={994}
        durationInFrames={33}
        name="Shot 13 - Template, Batch AI & MCP"
      >
        <Shot13RapidEscalation />
      </Sequence>
      <Sequence
        from={1027}
        durationInFrames={117}
        name="Shot 14 - Penilaian AI & Ulasan Salah"
      >
        <Shot14AIGradingReview />
      </Sequence>
      <Sequence
        from={1144}
        durationInFrames={43}
        name="Shot 15 - Live Monitoring Kelas"
      >
        <Shot15LiveMonitoringBurst />
      </Sequence>
      <Sequence
        from={1187}
        durationInFrames={41}
        name="Shot 16 - Punchline & PRO"
      >
        <Shot16ProPunchline />
      </Sequence>
      <Sequence from={1228} durationInFrames={122} name="Outro - Ulanganku">
        <OutroLockup />
      </Sequence>
    </>
  );
};

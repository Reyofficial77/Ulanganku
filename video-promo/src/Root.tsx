import { Composition } from "remotion";
import { UlangankuPromo } from "./UlangankuPromo";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="UlangankuPromo"
      component={UlangankuPromo}
      durationInFrames={1350}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};

import { RadarScope } from "@/components/hud/RadarBackground";
import { HudLoader } from "@/components/hud/Spinner";

// The Radar page has no layout around it, so its loader is the same faint
// scope it opens onto, with the status line in the middle.
export default function Loading() {
  return (
    <main aria-busy="true" className="fixed inset-0 overflow-hidden">
      <RadarScope />
      <div className="absolute inset-0 flex items-center justify-center">
        <HudLoader />
      </div>
    </main>
  );
}

import type { ReactNode } from "react";
import Spinner from "./Spinner";

// A button's label that turns into "spinner + Saving..." while its action
// runs (docs/erp-v5-roadmap.md, "Motion", phase 5): `children` is the
// normal label, `label` the busy one. The spinner takes the text colour, so
// it suits a green, red or plain button alike.
export default function BusyLabel({ busy, label, children }: { busy: boolean; label: string; children: ReactNode }) {
  if (!busy) return <>{children}</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Spinner size={12} />
      {label}
    </span>
  );
}

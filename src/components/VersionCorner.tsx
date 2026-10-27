import packageJson from "../../package.json";

// The app version, pinned bottom-right on every page (login included —
// rendered from the root layout). Invisible until hovered: the element
// itself is the hover target, so the empty-looking corner fades it in.
// A server component, so only the version string reaches the client, not
// package.json.
export default function VersionCorner() {
  return (
    <div className="fixed bottom-0 right-0 z-40 px-3 py-2 font-mono text-[10px] text-black/40 dark:text-white/40 opacity-0 hover:opacity-100 transition-opacity duration-200 select-none">
      v{packageJson.version}
    </div>
  );
}

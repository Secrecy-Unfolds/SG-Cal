"use client";

export type DepartmentOption = { id: number; name: string };

// Org-hierarchy dashboard redesign — the shared "which Department does
// this record belong to" field, added to every module's creation form
// that previously had no department attribution at all (Purchase Orders,
// Accounting Transactions, Inventory Items, Sales Orders), same spirit as
// TeamProjectPicker.tsx being shared across those same forms. When the
// form already has a Project selected via TeamProjectPicker, the
// department is derived from that Project (department_id is NOT NULL on
// every project) rather than asked twice — pass `derivedFrom` in that
// case and this renders read-only instead of a second, possibly
// contradicting picker.
export default function DepartmentPicker({
  departments,
  value,
  onChange,
  derivedFrom,
}: {
  departments: DepartmentOption[];
  value: number | null;
  onChange: (id: number | null) => void;
  derivedFrom?: string | null;
}) {
  if (derivedFrom) {
    return (
      <label className="block">
        <span className="block text-xs text-black/50 dark:text-white/50 mb-1">Department</span>
        <div className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/5 px-3 py-2 text-sm text-black/60 dark:text-white/60">
          {derivedFrom} <span className="text-black/40 dark:text-white/40">(from Project)</span>
        </div>
      </label>
    );
  }
  return (
    <label className="block">
      <span className="block text-xs text-black/50 dark:text-white/50 mb-1">Department</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
      >
        <option value="">— Select a Department —</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type ChartPoint = { label: string; value: number };

// Org-hierarchy dashboard redesign — the one shared chart primitive reused
// across every tier (Department/Director/Chief Officer/CEO) so a new
// chart is always "pass points, pick bar or line" rather than a bespoke
// recharts setup per panel. recharts renders raw SVG, so it can't pick up
// the app's dark: Tailwind classes — this watches <html>'s "dark" class
// directly (the same signal AppShell's own theme toggle sets) and swaps
// two fixed colors, mirroring globals.css's --accent-rgb light/dark pair.
export default function PanelChart({
  type,
  points,
  valueLabel,
}: {
  type: "line" | "bar";
  points: ChartPoint[];
  valueLabel?: string;
}) {
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    const observer = new MutationObserver(() => setIsDark(document.documentElement.classList.contains("dark")));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  if (points.length === 0) return null;
  const color = isDark ? "#00e676" : "#087a40";
  const gridColor = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const textColor = isDark ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.5)";
  const tooltipStyle = {
    fontSize: 12,
    borderRadius: 8,
    background: isDark ? "#0d1b2a" : "#ffffff",
    border: `1px solid ${gridColor}`,
    color: isDark ? "#ffffff" : "#000000",
  };

  return (
    <div className="h-32 mt-3 -mx-1">
      <ResponsiveContainer width="100%" height="100%">
        {type === "bar" ? (
          <BarChart data={points} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={gridColor} />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: textColor }} axisLine={false} tickLine={false} />
            <YAxis hide />
            <Tooltip
              formatter={(value) => [valueLabel ? `${value} ${valueLabel}` : `${value}`, ""]}
              contentStyle={tooltipStyle}
            />
            <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} />
          </BarChart>
        ) : (
          <LineChart data={points} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={gridColor} />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: textColor }} axisLine={false} tickLine={false} />
            <YAxis hide />
            <Tooltip
              formatter={(value) => [valueLabel ? `${value} ${valueLabel}` : `${value}`, ""]}
              contentStyle={tooltipStyle}
            />
            <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2} dot={false} />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

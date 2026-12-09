// Minimal stroke icons drawn for this app. 16px box, 1.5 stroke, currentColor.
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = (props: P) => ({ width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, focusable: false, ...props });

export const IconSun = (p: P) => <svg {...base(p)}><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></svg>;
export const IconMoon = (p: P) => <svg {...base(p)}><path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" /></svg>;
export const IconClose = (p: P) => <svg {...base(p)}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
export const IconRun = (p: P) => <svg {...base(p)}><path d="M5 3.5v9l7-4.5-7-4.5Z" /></svg>;
export const IconLedger = (p: P) => <svg {...base(p)}><path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11M5.5 2v12" /></svg>;
export const IconDrawer = (p: P) => <svg {...base(p)}><path d="M2 3h12v10H2zM2 9.5h12M4.5 6l1.5 1.5L4.5 9" /></svg>;
export const IconArrow = (p: P) => <svg {...base(p)}><path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5" /></svg>;
export const IconCopy = (p: P) => <svg {...base(p)}><path d="M5.5 5.5h7v7h-7z" /><path d="M3.5 10.5v-7h7" /></svg>;
export const IconDownload = (p: P) => <svg {...base(p)}><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>;
export const IconUpload = (p: P) => <svg {...base(p)}><path d="M8 10.5v-8M4.5 6 8 2.5 11.5 6M3 13.5h10" /></svg>;
export const IconReset = (p: P) => <svg {...base(p)}><path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5v2.5h2.5" /></svg>;
export const IconCheck = (p: P) => <svg {...base(p)}><path d="M3 8.5 6.5 12 13 4.5" /></svg>;
export const IconStop = (p: P) => <svg {...base(p)}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
export const IconDash = (p: P) => <svg {...base(p)}><path d="M4 8h8" /></svg>;
export const IconWarn = (p: P) => <svg {...base(p)}><path d="M8 2.5 14 13H2L8 2.5ZM8 6.5v3M8 11.2v.1" /></svg>;
export const IconSearch = (p: P) => <svg {...base(p)}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>;
export const IconChevron = (p: P) => <svg {...base(p)}><path d="m6 4 4 4-4 4" /></svg>;

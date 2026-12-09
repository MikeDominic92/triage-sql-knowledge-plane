import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EvalDrawer } from "./components/EvalDrawer";
import { GlanceStrip } from "./components/GlanceStrip";
import { TourDrawer } from "./components/TourDrawer";
import { Loading } from "./components/ui";
import { NAV, WorkspaceRail } from "./components/WorkspaceRail";
import { createApi, type Api } from "./lib/api";
import { AppContext, VIEW_IDS, type AppCtx, type DemoKind, type DemoRequest, type ViewId } from "./lib/context";
import { DEMO_VIEW } from "./lib/glance";
import { isTypingTarget, overlayOpen } from "./lib/keys";
import { DEFAULT_PROFILE, PROFILES } from "./lib/mockData";
import { applyTheme, hasStoredTheme, readTheme, type Theme } from "./lib/theme";
import type { Profile, ProfileId } from "./lib/types";
import { ArchitectureCard, ArchitectureView } from "./views/ArchitectureView";
import { KnowledgeView } from "./views/KnowledgeView";
import { OpsView } from "./views/OpsView";
import { SqlLabView } from "./views/SqlLabView";
import { TriageView } from "./views/TriageView";

const VIEWS: Record<ViewId, () => React.ReactNode> = {
  triage: () => <TriageView />,
  sql: () => <SqlLabView />,
  ops: () => <OpsView />,
  knowledge: () => <KnowledgeView />,
  architecture: () => <ArchitectureView />,
};

const isProfileId = (v: string | null, list: Profile[]): v is ProfileId => !!v && list.some((p) => p.id === v);
const isView = (v: string | null): v is ViewId => !!v && (VIEW_IDS as string[]).includes(v);

function readUrl() {
  const sp = new URLSearchParams(window.location.search);
  return { profile: sp.get("profile"), view: sp.get("view"), capture: sp.get("capture") };
}

function writeUrl(profile: ProfileId, view: ViewId) {
  const sp = new URLSearchParams(window.location.search);
  sp.set("profile", profile);
  sp.set("view", view);
  const next = `${window.location.pathname}?${sp.toString()}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, "", next);
  }
}

export default function App() {
  const [api, setApi] = useState<Api | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>(PROFILES);
  const initial = useMemo(readUrl, []);
  const [profile, setProfileState] = useState<ProfileId>(isProfileId(initial.profile, PROFILES) ? initial.profile : DEFAULT_PROFILE);
  const [view, setViewState] = useState<ViewId>(isView(initial.view) ? initial.view : initial.capture ? "architecture" : "triage");
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [dataVersion, setDataVersion] = useState(0);
  const [labOpen, setLabOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState("");
  const [demo, setDemo] = useState<DemoRequest | null>(null);
  const [takeaway, setTakeaway] = useState<string | null>(null);
  const demoSeq = useRef(0);
  const msgTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void createApi().then(async (a) => {
      if (cancelled) return;
      setApi(a);
      try {
        const res = await a.profiles();
        if (cancelled || !res.profiles?.length) return;
        setProfiles(res.profiles);
        if (!isProfileId(initial.profile, res.profiles) && res.default_profile) setProfileState(res.default_profile);
      } catch {
        /* keep built in preset metadata */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initial.profile]);

  // Follow the OS theme until the user picks one explicitly.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      if (hasStoredTheme()) return;
      const t: Theme = e.matches ? "dark" : "light";
      applyTheme(t, false);
      setTheme(t);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // "?" opens Lab & Evals from anywhere outside a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      e.preventDefault();
      setLabOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!initial.capture) writeUrl(profile, view);
  }, [profile, view, initial.capture]);

  const announce = useCallback((m: string) => {
    setMessage(m);
    window.clearTimeout(msgTimer.current);
    msgTimer.current = window.setTimeout(() => setMessage(""), 4000);
  }, []);

  const setProfile = useCallback((p: ProfileId) => {
    setProfileState(p);
    setDemo(null);
    setTakeaway(null);
  }, []);
  const setView = useCallback((v: ViewId) => {
    setViewState(v);
    window.scrollTo({ top: 0 });
  }, []);

  const startDemo = useCallback((kind: DemoKind) => {
    demoSeq.current += 1;
    setTakeaway(null);
    setViewState(DEMO_VIEW[kind]);
    setDemo({ kind, nonce: demoSeq.current });
  }, []);
  const finishDemo = useCallback((nonce: number, text: string) => {
    setDemo((d) => (d && d.nonce === nonce ? null : d));
    if (nonce === demoSeq.current) setTakeaway(text);
  }, []);

  const ctx: AppCtx | null = useMemo(
    () => api && {
      api, profile, profiles, profileMeta: profiles.find((p) => p.id === profile), setProfile, view, setView,
      dataVersion, bump: () => setDataVersion((v) => v + 1), announce, demo, startDemo, finishDemo,
    },
    [api, profile, profiles, setProfile, view, setView, dataVersion, announce, demo, startDemo, finishDemo],
  );

  if (!ctx) {
    return (
      <div className="main">
        <Loading label="Connecting to ResolveGraph" />
      </div>
    );
  }

  if (initial.capture) {
    return (
      <AppContext.Provider value={ctx}>
        <main className="capture-root">
          <ArchitectureCard capture />
        </main>
      </AppContext.Provider>
    );
  }

  async function reset() {
    if (!ctx) return;
    setResetting(true);
    try {
      const r = await ctx.api.reset();
      setDataVersion((v) => v + 1);
      setLabOpen(false);
      announce(`Workspace reset to seed ${r.seed}: ${r.ticket_count} tickets, receipt chain cleared.`);
    } catch (e) {
      announce(`Reset failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setResetting(false);
    }
  }

  const meta = ctx.profileMeta;
  const viewLabel = NAV.find((n) => n.id === view)?.label ?? view;

  return (
    <AppContext.Provider value={ctx}>
      <a href="#workspace" className="skip-link">
        Skip to workspace
      </a>
      <div className="shell">
        <WorkspaceRail
          theme={theme}
          onTheme={() => {
            const t: Theme = theme === "dark" ? "light" : "dark";
            applyTheme(t);
            setTheme(t);
          }}
          lab={{
            open: labOpen,
            onOpenChange: setLabOpen,
            onTour: () => setTourOpen(true),
            onEvals: () => setEvalOpen(true),
            onReset: reset,
            resetting,
          }}
        />

        <main id="workspace" className="main" tabIndex={-1}>
          <header className="page-head">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight lg:text-xl" data-testid="profile-title">{meta?.label ?? profile}</h1>
              <p className="mt-0.5 truncate text-sm text-ink-2" title={meta?.tagline} data-testid="profile-tagline">{meta?.tagline}</p>
            </div>
          </header>

          <GlanceStrip key={profile} takeaway={takeaway} />

          <section aria-label={viewLabel} data-testid={`panel-${view}`} key={view}>
            {VIEWS[view]()}
          </section>
        </main>
      </div>

      <div className="sr-only" role="status" aria-live="polite" data-testid="live-region">{message}</div>
      {message && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[45] flex justify-center px-3 lg:justify-end lg:px-6" aria-hidden>
          <div className="toast">{message}</div>
        </div>
      )}

      <TourDrawer open={tourOpen} onOpenChange={setTourOpen} onOpenEvals={() => setEvalOpen(true)} />
      <EvalDrawer open={evalOpen} onOpenChange={setEvalOpen} />
    </AppContext.Provider>
  );
}

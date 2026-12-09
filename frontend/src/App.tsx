import { Tabs } from "@base-ui/react/tabs";
import { BookOpenCheck, Database, LineChart, ListChecks, Network } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EvalDrawer } from "./components/EvalDrawer";
import { TopChrome } from "./components/TopChrome";
import { TourDrawer } from "./components/TourDrawer";
import { Loading } from "./components/ui";
import { createApi, type Api } from "./lib/api";
import { AppContext, VIEW_IDS, type AppCtx, type ViewId } from "./lib/context";
import { DEFAULT_PROFILE, PROFILES } from "./lib/mockData";
import { applyTheme, hasStoredTheme, readTheme, type Theme } from "./lib/theme";
import type { Profile, ProfileId } from "./lib/types";
import { ArchitectureCard, ArchitectureView } from "./views/ArchitectureView";
import { KnowledgeView } from "./views/KnowledgeView";
import { OpsView } from "./views/OpsView";
import { SqlLabView } from "./views/SqlLabView";
import { TriageView } from "./views/TriageView";

const TABS: Array<{ id: ViewId; label: string; short: string; icon: React.ReactNode }> = [
  { id: "triage", label: "Triage Queue", short: "Triage", icon: <ListChecks aria-hidden /> },
  { id: "sql", label: "SQL Root-Cause Lab", short: "SQL Lab", icon: <Database aria-hidden /> },
  { id: "ops", label: "Weekly AI Ops Review", short: "AI Ops", icon: <LineChart aria-hidden /> },
  { id: "knowledge", label: "Knowledge Factory", short: "Knowledge", icon: <BookOpenCheck aria-hidden /> },
  { id: "architecture", label: "Architecture and Proof", short: "Architecture", icon: <Network aria-hidden /> },
];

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
  const [tourOpen, setTourOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState("");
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
  }, []);
  const setView = useCallback((v: ViewId) => {
    setViewState(v);
    window.scrollTo({ top: 0 });
  }, []);

  const ctx: AppCtx | null = useMemo(
    () => api && {
      api, profile, profiles, profileMeta: profiles.find((p) => p.id === profile), setProfile, view, setView,
      dataVersion, bump: () => setDataVersion((v) => v + 1), announce,
    },
    [api, profile, profiles, setProfile, view, setView, dataVersion, announce],
  );

  if (!ctx) {
    return (
      <div className="page">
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
      announce(`Demo data reset to seed ${r.seed}: ${r.ticket_count} tickets, receipt chain cleared.`);
    } catch (e) {
      announce(`Reset failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setResetting(false);
    }
  }

  const meta = ctx.profileMeta;

  return (
    <AppContext.Provider value={ctx}>
      <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-card focus:p-3">
        Skip to workspace
      </a>
      <TopChrome
        theme={theme}
        onTheme={() => {
          const t: Theme = theme === "dark" ? "light" : "dark";
          applyTheme(t);
          setTheme(t);
        }}
        onTour={() => setTourOpen(true)}
        onEvals={() => setEvalOpen(true)}
        onReset={reset}
        resetting={resetting}
      />

      <main id="workspace" className="page pb-16 pt-5">
        <div className="mb-4 grid gap-1">
          <p className="text-sm font-semibold text-ink-2" data-testid="profile-archetype">{meta?.company_archetype}</p>
          <h1 className="text-xl font-semibold md:text-2xl" data-testid="profile-title">{meta?.label ?? profile}</h1>
          <p className="prose-read text-ink-2" data-testid="profile-tagline">{meta?.tagline}</p>
        </div>

        <Tabs.Root value={view} onValueChange={(v) => setView(v as ViewId)}>
          <Tabs.List className="tab-list" aria-label="Workspace views">
            {TABS.map((t) => (
              <Tabs.Tab key={t.id} value={t.id} className="tab" data-testid={`tab-${t.id}`}>
                {t.icon}
                <span className="hidden md:inline">{t.label}</span>
                <span className="md:hidden">{t.short}</span>
              </Tabs.Tab>
            ))}
            <Tabs.Indicator className="tab-indicator" />
          </Tabs.List>
          <div className="pt-4">
            <Tabs.Panel value="triage" data-testid="panel-triage"><TriageView /></Tabs.Panel>
            <Tabs.Panel value="sql" data-testid="panel-sql"><SqlLabView /></Tabs.Panel>
            <Tabs.Panel value="ops" data-testid="panel-ops"><OpsView /></Tabs.Panel>
            <Tabs.Panel value="knowledge" data-testid="panel-knowledge"><KnowledgeView /></Tabs.Panel>
            <Tabs.Panel value="architecture" data-testid="panel-architecture"><ArchitectureView /></Tabs.Panel>
          </div>
        </Tabs.Root>
      </main>

      <footer className="page pb-10 text-xs text-ink-3">
        Synthetic data only, seed <span className="num">20261207</span>. RFC 2606 domains. No autonomous sends.
      </footer>

      <div className="sr-only" role="status" aria-live="polite" data-testid="live-region">{message}</div>
      {message && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[45] flex justify-center px-3" aria-hidden>
          <div className="card max-w-full px-4 py-2.5 text-sm font-medium">{message}</div>
        </div>
      )}

      <TourDrawer open={tourOpen} onOpenChange={setTourOpen} onOpenEvals={() => setEvalOpen(true)} />
      <EvalDrawer open={evalOpen} onOpenChange={setEvalOpen} />
    </AppContext.Provider>
  );
}

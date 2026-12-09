import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditionIndex, type IndexItem } from "./components/EditionIndex";
import { EvalDrawer } from "./components/EvalDrawer";
import { Footer } from "./components/Footer";
import { LabPopover } from "./components/LabPopover";
import { Masthead } from "./components/Masthead";
import { QuickJump } from "./components/QuickJump";
import { SqlDrawer } from "./components/SqlDrawer";
import { Standfirst } from "./components/Standfirst";
import { useAsync } from "./hooks/useAsync";
import { createApi, resolveMode } from "./lib/api";
import { AppContext, CHAPTER_IDS, CHAPTERS, type AppCtx, type SqlRequest } from "./lib/context";
import { failuresFor } from "./lib/failures";
import { isTypingTarget, overlayOpen } from "./lib/keys";
import { onSync, readLocal, writeLocal } from "./lib/persistence";
import { DEFECTS } from "./lib/rcaDefects";
import { DEFAULT_PROFILE, PROFILES } from "./lib/seedData";
import { sqlite } from "./lib/sqliteClient";
import type { EngineInfo } from "./lib/sqliteProtocol";
import { applyTheme, hasStoredTheme, readTheme, type Theme } from "./lib/theme";
import type { ChapterId, ProfileId } from "./lib/types";
import { ArchitectureView } from "./views/ArchitectureView";
import { KnowledgeView } from "./views/KnowledgeView";
import { NotebookView } from "./views/NotebookView";
import { OpsView } from "./views/OpsView";
import { TestTicketDrawer } from "./views/TestTicketDrawer";
import { TriageView } from "./views/TriageView";

const isProfile = (v: string | null | undefined): v is ProfileId => !!v && PROFILES.some((p) => p.id === v);
const isChapter = (v: string | null | undefined): v is ChapterId => !!v && (CHAPTER_IDS as string[]).includes(v);

function initialRoute(): { profile: ProfileId; chapter: ChapterId } {
  const sp = new URLSearchParams(window.location.search);
  const local = readLocal();
  const profile = isProfile(sp.get("profile")) ? (sp.get("profile") as ProfileId) : isProfile(local.profile) ? local.profile : DEFAULT_PROFILE;
  const chapter = isChapter(sp.get("chapter")) ? (sp.get("chapter") as ChapterId) : isChapter(local.chapter) ? local.chapter : "triage";
  return { profile, chapter };
}

const VIEWS: Record<ChapterId, () => React.ReactNode> = {
  triage: () => <TriageView />,
  sql: () => <NotebookView />,
  ops: () => <OpsView />,
  knowledge: () => <KnowledgeView />,
  architecture: () => <ArchitectureView />,
};

export default function App() {
  const mode = useMemo(resolveMode, []);
  const api = useMemo(() => createApi(mode), [mode]);
  const init = useMemo(initialRoute, []);
  const [profile, setProfileState] = useState<ProfileId>(init.profile);
  const [chapter, setChapterState] = useState<ChapterId>(init.chapter);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [message, setMessage] = useState("");
  const [toastVisible, setToastVisible] = useState(false);
  const [selection, setSelection] = useState<Record<string, string | null>>({});
  const [sqlReq, setSqlReq] = useState<SqlRequest | null>(null);
  const [sqlOpen, setSqlOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const sqlNonce = useRef(0);
  const msgTimer = useRef<number | undefined>(undefined);
  const sheetRef = useRef<HTMLElement>(null);

  // Boot SQLite WASM and verify SELECT sqlite_version() before the dateline claims it.
  useEffect(() => {
    sqlite.info().then(setEngine, (e: unknown) => setEngineError(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    sp.set("profile", profile);
    sp.set("chapter", chapter);
    window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}${window.location.hash}`);
    writeLocal({ profile, chapter });
  }, [profile, chapter]);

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

  const announce = useCallback((m: string, opts?: { quiet?: boolean }) => {
    setMessage(m);
    setToastVisible(!opts?.quiet);
    window.clearTimeout(msgTimer.current);
    msgTimer.current = window.setTimeout(() => setMessage(""), 5000);
  }, []);

  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  // Other tabs (or an import) changed persisted state: re-read everything.
  useEffect(
    () =>
      onSync((m, remote) => {
        if (m.type === "reset" || m.type === "import") {
          setSelection({});
          bump();
          if (remote) announce(m.type === "reset" ? "Another tab reset the demo to seed 20261207." : "Another tab imported a saved state.");
        } else if (remote) {
          bump();
        }
      }),
    [bump, announce],
  );

  const setChapter = useCallback((c: ChapterId) => {
    setChapterState(c);
    requestAnimationFrame(() => {
      const el = sheetRef.current;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
    });
  }, []);

  const setProfile = useCallback((p: ProfileId) => {
    setProfileState(p);
    setSelection({});
  }, []);

  const select = useCallback((scope: string, id: string | null) => setSelection((s) => (s[scope] === id ? s : { ...s, [scope]: id })), []);

  const openSql = useCallback((sql?: string, label?: string) => {
    if (sql !== undefined) {
      sqlNonce.current += 1;
      setSqlReq({ sql, label, nonce: sqlNonce.current });
    }
    setSqlOpen(true);
  }, []);

  const tickets = useAsync(() => api.tickets(profile), [api, profile, dataVersion]);

  // Quick index: the j/k list for the active chapter.
  const index = useMemo((): { scope: string; label: string; items: IndexItem[] } | null => {
    if (chapter === "triage") {
      return {
        scope: "ticket",
        label: "Ticket index",
        items: (tickets.data ?? []).map((t) => ({ id: t.external_key, key: t.external_key, text: t.subject, mark: t.latest_decision ?? undefined })),
      };
    }
    if (chapter === "sql") return { scope: "defect", label: "Defect index", items: DEFECTS.map((d) => ({ id: d.id, key: d.key, text: d.title })) };
    if (chapter === "ops") return { scope: "failure", label: "Failure index", items: failuresFor(profile).map((f) => ({ id: f.id, key: f.id, text: f.question })) };
    return null;
  }, [chapter, tickets.data, profile]);

  // Keep a valid selection for the active quick index.
  useEffect(() => {
    if (!index || !index.items.length) return;
    const cur = selection[index.scope];
    if (!cur || !index.items.some((i) => i.id === cur)) select(index.scope, index.items[0]!.id);
  }, [index, selection, select]);

  // Global keys: j/k walk the index, Cmd/Ctrl+K jumps, ? opens Lab & State.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setJumpOpen(true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.key === "?") {
        e.preventDefault();
        setLabOpen(true);
        return;
      }
      if ((e.key === "j" || e.key === "k") && index?.items.length) {
        e.preventDefault();
        const items = index.items;
        const i = items.findIndex((x) => x.id === selection[index.scope]);
        const next = i < 0 ? 0 : e.key === "j" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        select(index.scope, items[next]!.id);
        document.querySelector(`[data-index-id="${items[next]!.id}"]`)?.scrollIntoView({ block: "nearest" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, selection, select]);

  const ctx: AppCtx = useMemo(
    () => ({
      api, mode, profile, chapter, setChapter, engine, engineError, dataVersion, bump, announce, openSql,
      openTestTicket: () => setTestOpen(true), selection, select,
    }),
    [api, mode, profile, chapter, setChapter, engine, engineError, dataVersion, bump, announce, openSql, selection, select],
  );

  const chapterMeta = CHAPTERS.find((c) => c.id === chapter)!;

  return (
    <AppContext.Provider value={ctx}>
      <a href="#sheet" className="skip-link">Skip to the reading column</a>
      <Masthead
        profile={profile}
        onProfile={setProfile}
        theme={theme}
        onTheme={() => {
          const t: Theme = theme === "dark" ? "light" : "dark";
          applyTheme(t);
          setTheme(t);
        }}
        labOpen={labOpen}
        onLab={() => setLabOpen((o) => !o)}
      />
      <LabPopover
        open={labOpen}
        onClose={() => setLabOpen(false)}
        onEvals={() => { setLabOpen(false); setEvalOpen(true); }}
        onTest={() => { setLabOpen(false); setTestOpen(true); }}
        onSql={() => { setLabOpen(false); openSql(); }}
        onJump={() => { setLabOpen(false); setJumpOpen(true); }}
      />
      <Standfirst key={profile} />

      <div className={`ledger${sqlOpen ? " has-drawer" : ""}`}>
        <EditionIndex index={index} onOpenSql={() => openSql()} />
        <main id="sheet" ref={sheetRef} className="sheet" tabIndex={-1} aria-labelledby="chapter-title" data-testid={`chapter-${chapter}`}>
          <header className="chapter-head">
            <h2 id="chapter-title" className="chapter-title">{chapterMeta.label}</h2>
            <p className="chapter-dek">{chapterMeta.dek}</p>
          </header>
          {VIEWS[chapter]()}
        </main>
      </div>

      <Footer onReset={() => setSelection({})} />

      <div className="sr-only" role="status" aria-live="polite" data-testid="live-region">{message}</div>
      {message && toastVisible && <div className="toast glass" aria-hidden>{message}</div>}

      <SqlDrawer open={sqlOpen} onClose={() => setSqlOpen(false)} request={sqlReq} />
      <QuickJump
        open={jumpOpen}
        onClose={() => setJumpOpen(false)}
        tickets={tickets.data ?? []}
        onAction={(a) => {
          setJumpOpen(false);
          if (a.kind === "chapter") setChapter(a.id as ChapterId);
          else if (a.kind === "ticket") { setChapter("triage"); select("ticket", a.id); }
          else if (a.kind === "defect") { setChapter("sql"); select("defect", a.id); }
          else if (a.id === "sql") openSql();
          else if (a.id === "test") setTestOpen(true);
          else if (a.id === "evals") setEvalOpen(true);
          else if (a.id === "lab") setLabOpen(true);
        }}
      />
      <EvalDrawer open={evalOpen} onClose={() => setEvalOpen(false)} />
      <TestTicketDrawer open={testOpen} onClose={() => setTestOpen(false)} />
    </AppContext.Provider>
  );
}

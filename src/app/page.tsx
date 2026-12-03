'use client'

import { useEffect, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowUpRight,
  BookMarked,
  Clapperboard,
  Clock,
  DatabaseBackup,
  Dices,
  FlaskConical,
  Hourglass,
  KeyRound,
  ListChecks,
  Network,
  PlugZap,
  ShieldCheck,
  Terminal,
  ToggleLeft,
  Zap,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

/* ------------------------------------------------------------------ */
/* Types & config                                                      */
/* ------------------------------------------------------------------ */

type HubView = 'tools' | 'docs'

type ToolId =
  | 'envledger'
  | 'pageproof'
  | 'queuelens'
  | 'racebench'
  | 'cronatlas'
  | 'flagscope'
  | 'erroratlas'
  | 'timecop'
  | 'flakeguard'
  | 'backfillkit'
  | 'socketproof'
  | 'migrationrehearsal'
type ToolStatus = 'checking' | 'live' | 'offline'

interface Accent {
  /** card top border (accent stripe) */
  cardTop: string
  /** card hover border color */
  cardHover: string
  /** ring applied to the selected card */
  cardSelected: string
  /** icon tile */
  iconBox: string
  /** accent text */
  text: string
  /** feature chip */
  chip: string
  /** "Live" badge */
  liveBadge: string
  /** small accent dot (tabs) */
  dot: string
}

interface Tool {
  id: ToolId
  name: string
  port: number
  folder: string
  tagline: string
  features: readonly string[]
  icon: LucideIcon
  accent: Accent
}

const TOOLS: readonly Tool[] = [
  {
    id: 'envledger',
    name: 'EnvLedger',
    port: 3101,
    folder: 'envledger',
    tagline:
      'Env-var contract auditor: code usage ⇄ .env ⇄ compose ⇄ CI drift matrix + Zod codegen',
    features: ['Drift matrix', 'Secret hygiene', 'Zod codegen', 'CI gate'],
    icon: KeyRound,
    accent: {
      cardTop: 'border-t-2 border-t-emerald-400',
      cardHover: 'hover:border-emerald-500/40',
      cardSelected: 'ring-1 ring-emerald-500/40',
      iconBox: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      text: 'text-emerald-300',
      chip: 'border-emerald-500/30 text-emerald-200/90',
      liveBadge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
      dot: 'bg-emerald-400',
    },
  },
  {
    id: 'pageproof',
    name: 'PageProof',
    port: 3102,
    folder: 'pageproof',
    tagline:
      'Pagination correctness prover: catches skipped & duplicated rows under concurrent mutation',
    features: ['Completeness walks', 'Stability under mutation', 'Boundary probes', 'Cursor soundness'],
    icon: ListChecks,
    accent: {
      cardTop: 'border-t-2 border-t-violet-400',
      cardHover: 'hover:border-violet-500/40',
      cardSelected: 'ring-1 ring-violet-500/40',
      iconBox: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
      text: 'text-violet-300',
      chip: 'border-violet-500/30 text-violet-200/90',
      liveBadge: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
      dot: 'bg-violet-400',
    },
  },
  {
    id: 'queuelens',
    name: 'QueueLens',
    port: 3103,
    folder: 'queuelens',
    tagline:
      'Static BullMQ/RabbitMQ topology auditor (+ optional Redis probe): black holes, orphans, retry/DLQ debt',
    features: ['Topology graph', '7 audit rules', 'Mermaid export', 'Live Redis probe'],
    icon: Network,
    accent: {
      cardTop: 'border-t-2 border-t-amber-400',
      cardHover: 'hover:border-amber-500/40',
      cardSelected: 'ring-1 ring-amber-500/40',
      iconBox: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      text: 'text-amber-300',
      chip: 'border-amber-500/30 text-amber-200/90',
      liveBadge: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
      dot: 'bg-amber-400',
    },
  },
  {
    id: 'racebench',
    name: 'RaceBench',
    port: 3104,
    folder: 'racebench',
    tagline:
      'Declarative concurrency property tests: parallel HTTP fires + exact-count / at-most / uniqueness / monotonic',
    features: ['Parallel firing', '4 invariant kinds', 'Request timeline', 'Diagnosis reports'],
    icon: Zap,
    accent: {
      cardTop: 'border-t-2 border-t-rose-400',
      cardHover: 'hover:border-rose-500/40',
      cardSelected: 'ring-1 ring-rose-500/40',
      iconBox: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
      text: 'text-rose-300',
      chip: 'border-rose-500/30 text-rose-200/90',
      liveBadge: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
      dot: 'bg-rose-400',
    },
  },
  {
    id: 'cronatlas',
    name: 'CronAtlas',
    port: 3105,
    folder: 'cronatlas',
    tagline:
      'Repo-wide schedule census & auditor: invalid crons, duplicates, hot-loop & DST heuristics',
    features: ['Schedule census', 'Cron validation', 'DST heuristics', 'CI gate'],
    icon: Clock,
    accent: {
      cardTop: 'border-t-2 border-t-cyan-400',
      cardHover: 'hover:border-cyan-500/40',
      cardSelected: 'ring-1 ring-cyan-500/40',
      iconBox: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
      text: 'text-cyan-300',
      chip: 'border-cyan-500/30 text-cyan-200/90',
      liveBadge: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
      dot: 'bg-cyan-400',
    },
  },
  {
    id: 'flagscope',
    name: 'FlagScope',
    port: 3106,
    folder: 'flagscope',
    tagline:
      'Feature-flag debt auditor: ghost & stale flags, missing owners, nested-flag explosions',
    features: ['Lifecycle matrix', '6 audit rules', 'Typed flags codegen', 'CI gate'],
    icon: ToggleLeft,
    accent: {
      cardTop: 'border-t-2 border-t-fuchsia-400',
      cardHover: 'hover:border-fuchsia-500/40',
      cardSelected: 'ring-1 ring-fuchsia-500/40',
      iconBox: 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300',
      text: 'text-fuchsia-300',
      chip: 'border-fuchsia-500/30 text-fuchsia-200/90',
      liveBadge: 'border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300',
      dot: 'bg-fuchsia-400',
    },
  },
  {
    id: 'erroratlas',
    name: 'ErrorAtlas',
    port: 3107,
    folder: 'erroratlas',
    tagline:
      'Versioned error-code registry: unregistered codes, dead entries, message drift — gated in CI',
    features: ['Registry table', '6 audit rules', 'Error class codegen', 'CI gate'],
    icon: BookMarked,
    accent: {
      cardTop: 'border-t-2 border-t-lime-400',
      cardHover: 'hover:border-lime-500/40',
      cardSelected: 'ring-1 ring-lime-500/40',
      iconBox: 'border-lime-500/30 bg-lime-500/10 text-lime-300',
      text: 'text-lime-300',
      chip: 'border-lime-500/30 text-lime-200/90',
      liveBadge: 'border-lime-500/40 bg-lime-500/10 text-lime-300',
      dot: 'bg-lime-400',
    },
  },
  {
    id: 'timecop',
    name: 'TimeCop',
    port: 3108,
    folder: 'timecop',
    tagline:
      'Time & timezone correctness auditor: DST off-by-ones, locale drift, ambiguous date parsing',
    features: ['8 time rules', 'Safe-time codegen', 'API census', 'CI gate'],
    icon: Hourglass,
    accent: {
      cardTop: 'border-t-2 border-t-teal-400',
      cardHover: 'hover:border-teal-500/40',
      cardSelected: 'ring-1 ring-teal-500/40',
      iconBox: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
      text: 'text-teal-300',
      chip: 'border-teal-500/30 text-teal-200/90',
      liveBadge: 'border-teal-500/40 bg-teal-500/10 text-teal-300',
      dot: 'bg-teal-400',
    },
  },
  {
    id: 'flakeguard',
    name: 'FlakeGuard',
    port: 3109,
    folder: 'flakeguard',
    tagline:
      'Flaky-test quarantine & weighted scoring: flip/fail rates, auto-quarantine, owner routing',
    features: ['Flake scoring', 'Quarantine board', 'Owner routing', 'CI gate'],
    icon: Dices,
    accent: {
      cardTop: 'border-t-2 border-t-orange-400',
      cardHover: 'hover:border-orange-500/40',
      cardSelected: 'ring-1 ring-orange-500/40',
      iconBox: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
      text: 'text-orange-300',
      chip: 'border-orange-500/30 text-orange-200/90',
      liveBadge: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
      dot: 'bg-orange-400',
    },
  },
  {
    id: 'backfillkit',
    name: 'BackfillKit',
    port: 3110,
    folder: 'backfillkit',
    tagline:
      'Resumable, chunked JSONL backfills: dry-run diffs, checkpoints, throttle & live progress',
    features: ['Dry-run diffs', 'Checkpointed resume', 'Throttle & ETA', 'Post-run verify'],
    icon: DatabaseBackup,
    accent: {
      cardTop: 'border-t-2 border-t-green-400',
      cardHover: 'hover:border-green-500/40',
      cardSelected: 'ring-1 ring-green-500/40',
      iconBox: 'border-green-500/30 bg-green-500/10 text-green-300',
      text: 'text-green-300',
      chip: 'border-green-500/30 text-green-200/90',
      liveBadge: 'border-green-500/40 bg-green-500/10 text-green-300',
      dot: 'bg-green-400',
    },
  },
  {
    id: 'socketproof',
    name: 'SocketProof',
    port: 3111,
    folder: 'socketproof',
    tagline:
      'Record, replay & chaos-test WebSocket JSON contracts: shallow schema inference, dupes, reconnect gaps',
    features: ['Trace recording', 'Schema inference', 'Chaos replay', 'Scenario tests'],
    icon: PlugZap,
    accent: {
      cardTop: 'border-t-2 border-t-pink-400',
      cardHover: 'hover:border-pink-500/40',
      cardSelected: 'ring-1 ring-pink-500/40',
      iconBox: 'border-pink-500/30 bg-pink-500/10 text-pink-300',
      text: 'text-pink-300',
      chip: 'border-pink-500/30 text-pink-200/90',
      liveBadge: 'border-pink-500/40 bg-pink-500/10 text-pink-300',
      dot: 'bg-pink-400',
    },
  },
  {
    id: 'migrationrehearsal',
    name: 'MigrationRehearsal',
    port: 3114,
    folder: 'migrationrehearsal',
    tagline:
      'Static SQL migration rehearsal on hand-authored prod-shape stats: lock estimates, dangerous ops, gate',
    features: ['Lock-band timeline', 'Dangerous-op rules', 'Rollback rehearsal', 'Downtime gate'],
    icon: Clapperboard,
    accent: {
      cardTop: 'border-t-2 border-t-red-400',
      cardHover: 'hover:border-red-500/40',
      cardSelected: 'ring-1 ring-red-500/40',
      iconBox: 'border-red-500/30 bg-red-500/10 text-red-300',
      text: 'text-red-300',
      chip: 'border-red-500/30 text-red-200/90',
      liveBadge: 'border-red-500/40 bg-red-500/10 text-red-300',
      dot: 'bg-red-400',
    },
  },
] as const

const INITIAL_STATUSES: Record<ToolId, ToolStatus> = {
  envledger: 'checking',
  pageproof: 'checking',
  queuelens: 'checking',
  racebench: 'checking',
  cronatlas: 'checking',
  flagscope: 'checking',
  erroratlas: 'checking',
  timecop: 'checking',
  flakeguard: 'checking',
  backfillkit: 'checking',
  socketproof: 'checking',
  migrationrehearsal: 'checking',
}

const LAB_PRINCIPLES: readonly { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Terminal,
    title: 'One engine, two surfaces',
    body: 'CLI ⇄ UI parity by construction — every dashboard view renders the same engine the CLI calls.',
  },
  {
    icon: FlaskConical,
    title: 'Planted-bug fixtures as the test suite',
    body: 'Every rule proves it catches its bug — each auditor ships fixtures with known defects it must flag.',
  },
  {
    icon: ShieldCheck,
    title: 'CI-gated from day one',
    body: 'SARIF output, baselines, exit codes — drop any tool into a pipeline as a merge gate.',
  },
]

const HEALTH_POLL_MS = 20_000
const HEALTH_TIMEOUT_MS = 2_500

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function StatusDot({ status }: { status: ToolStatus }) {
  if (status === 'live') {
    return (
      <span aria-hidden="true" className="relative flex size-2.5 shrink-0">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-2.5 shrink-0 rounded-full bg-slate-600',
        status === 'checking' && 'animate-pulse'
      )}
    />
  )
}

function StatusBadge({ status, accent }: { status: ToolStatus; accent: Accent }) {
  if (status === 'live') {
    return (
      <Badge variant="outline" className={cn('gap-1.5', accent.liveBadge)}>
        <span aria-hidden="true" className={cn('size-1.5 rounded-full', accent.dot)} />
        Live
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="gap-1.5 border-slate-700 text-slate-400">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-600" />
      {status === 'checking' ? 'Checking' : 'Offline'}
    </Badge>
  )
}

function statusLabel(status: ToolStatus): string {
  if (status === 'live') return 'Live'
  return status === 'checking' ? 'Checking…' : 'Offline'
}

function ToolCard({
  tool,
  status,
  selected,
  onPreview,
}: {
  tool: Tool
  status: ToolStatus
  selected: boolean
  onPreview: (id: ToolId) => void
}) {
  const Icon = tool.icon
  return (
    <Card
      className={cn(
        'relative gap-4 border-slate-800 bg-slate-900/60 py-6 transition-colors duration-200',
        tool.accent.cardTop,
        tool.accent.cardHover,
        selected && tool.accent.cardSelected
      )}
    >
      <CardHeader>
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg border',
              tool.accent.iconBox
            )}
          >
            <Icon className="size-4.5" />
          </span>
          <CardTitle className="text-base text-slate-100">{tool.name}</CardTitle>
        </div>
        <CardAction>
          <StatusBadge status={status} accent={tool.accent} />
        </CardAction>
        <CardDescription className="pt-1 leading-relaxed text-slate-400">
          {tool.tagline}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul aria-label={`${tool.name} features`} className="flex flex-wrap gap-1.5">
          {tool.features.map((feature) => (
            <li
              key={feature}
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                tool.accent.chip
              )}
            >
              {feature}
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter className="gap-3 border-slate-800/70 [.border-t]:pt-4">
        <span className="font-mono text-xs text-slate-500">:{tool.port}</span>
        <div className="ml-auto flex items-center gap-3">
          <a
            href={`http://127.0.0.1:${tool.port}/`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-100"
            aria-label={`Open ${tool.name} UI in a new tab`}
          >
            Open UI
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </a>
          <Button
            variant="outline"
            size="sm"
            className="h-8 border-slate-700 bg-slate-900 px-3 text-xs text-slate-200 hover:bg-slate-800 hover:text-slate-50"
            onClick={() => onPreview(tool.id)}
            aria-label={`Preview ${tool.name} in the embedded viewer`}
          >
            Preview
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Home() {
  const [statuses, setStatuses] = useState<Record<ToolId, ToolStatus>>(INITIAL_STATUSES)
  const [selected, setSelected] = useState<ToolId>('envledger')
  const [hubView, setHubView] = useState<HubView>('tools')
  const [docsHtml, setDocsHtml] = useState<string | null>(null)
  const [docsError, setDocsError] = useState<string | null>(null)
  const [docsLoading, setDocsLoading] = useState(false)

  useEffect(() => {
    if (hubView !== 'docs') return
    let cancelled = false
    setDocsLoading(true)
    setDocsError(null)
    void (async () => {
      try {
        const res = await fetch('/api/docs', { cache: 'no-store' })
        const data = (await res.json()) as { html?: string; error?: string }
        if (cancelled) return
        if (!res.ok || !data.html) {
          setDocsError(data.error ?? 'Failed to load lab docs')
          setDocsHtml(null)
          return
        }
        setDocsHtml(data.html)
      } catch {
        if (!cancelled) {
          setDocsError('Failed to load lab docs')
          setDocsHtml(null)
        }
      } finally {
        if (!cancelled) setDocsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [hubView])

  useEffect(() => {
    let cancelled = false

    const checkTool = async (tool: Tool): Promise<void> => {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS)
      try {
        const res = await fetch(`/api/health?XTransformPort=${tool.port}`, {
          signal: controller.signal,
        })
        if (cancelled) return
        setStatuses((prev) => ({ ...prev, [tool.id]: res.ok ? 'live' : 'offline' }))
      } catch {
        // offline / aborted — expected while mini-services boot; stay quiet
        if (!cancelled) setStatuses((prev) => ({ ...prev, [tool.id]: 'offline' }))
      } finally {
        clearTimeout(timeout)
      }
    }

    const poll = (): void => {
      TOOLS.forEach((tool) => void checkTool(tool))
    }

    poll()
    const interval = setInterval(poll, HEALTH_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  const handlePreview = (id: ToolId): void => {
    setSelected(id)
    document.getElementById('embedded-viewer')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="dark relative flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* ambient background glows */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/4 size-96 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute -right-24 top-24 size-80 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="absolute -left-24 top-[560px] size-80 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="absolute bottom-24 right-1/4 size-96 rounded-full bg-rose-500/10 blur-3xl" />
      </div>

      {/* Sticky chrome — same Tools | Docs pattern as each tool’s site-header tabs */}
      <div className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="size-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
            <span className="text-sm font-bold tracking-tight text-slate-100">DevTools Lab</span>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
              hub
            </span>
          </div>
          <nav role="tablist" aria-label="Lab views" className="flex gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={hubView === 'tools'}
              className={cn(
                'border-b-2 px-3 py-2 text-sm font-semibold transition-colors',
                hubView === 'tools'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              )}
              onClick={() => setHubView('tools')}
            >
              Tools
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hubView === 'docs'}
              className={cn(
                'border-b-2 px-3 py-2 text-sm font-semibold transition-colors',
                hubView === 'docs'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              )}
              onClick={() => setHubView('docs')}
            >
              Docs
            </button>
          </nav>
        </div>
      </div>

      {/* ------------------------------- header / hero ------------------------------ */}
      {hubView === 'tools' && (
      <header className="relative mx-auto w-full max-w-6xl px-4 pb-10 pt-14 sm:px-6 sm:pt-20 lg:px-8">
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-slate-400">
          Anik Paul · DevTools Lab
        </p>
        <h1 className="mt-4 max-w-3xl text-balance text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
          <span className="bg-gradient-to-r from-emerald-300 via-amber-300 to-rose-300 bg-clip-text text-transparent">
            Production-stress
          </span>{' '}
          tools for engineers.
        </h1>
        <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-slate-400 sm:text-lg">
          Twelve independent, open-source developer tools. One engine each, two surfaces — CLI and UI
          in full parity. Every rule proven against planted-bug fixtures.
        </p>

        {/* live status strip */}
        <div className="mt-10 border-y border-slate-800/80 bg-slate-900/30 py-4">
          <ul aria-label="Live health status of each tool" className="flex flex-wrap items-center gap-x-7 gap-y-3">
            {TOOLS.map((tool) => (
              <li key={tool.id} className="flex items-center gap-2">
                <StatusDot status={statuses[tool.id]} />
                <span className="text-sm font-medium text-slate-300">{tool.name}</span>
                <span className="font-mono text-xs text-slate-500">:{tool.port}</span>
                <span
                  className={cn(
                    'text-xs',
                    statuses[tool.id] === 'live' ? 'text-emerald-400' : 'text-slate-500'
                  )}
                >
                  {statusLabel(statuses[tool.id])}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </header>
      )}

      <main className="relative">
        {/* ------------------------------- lab Docs tab ------------------------------ */}
        {hubView === 'docs' && (
          <section
            id="lab-docs"
            aria-label="Lab documentation"
            className="lab-docs-main"
          >
            {docsLoading && <p className="lab-docs-status">Loading docs…</p>}
            {docsError && <p className="lab-docs-status lab-docs-status-error">{docsError}</p>}
            {docsHtml && (
              <article
                className="docs"
                dangerouslySetInnerHTML={{ __html: docsHtml }}
              />
            )}
          </section>
        )}

        {/* ------------------------------- tool cards ------------------------------ */}
        {hubView === 'tools' && (
        <>
        <section
          aria-labelledby="tools-heading"
          className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 lg:px-8"
        >
          <h2 id="tools-heading" className="text-2xl font-semibold tracking-tight">
            The tools
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Each tool is a separate mini-service with its own dashboard. Preview it inline below or
            open it in a dedicated tab.
          </p>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {TOOLS.map((tool) => (
              <ToolCard
                key={tool.id}
                tool={tool}
                status={statuses[tool.id]}
                selected={selected === tool.id}
                onPreview={handlePreview}
              />
            ))}
          </div>
        </section>

        {/* ----------------------------- embedded viewer ---------------------------- */}
        <section
          id="embedded-viewer"
          aria-labelledby="viewer-heading"
          className="mx-auto w-full max-w-6xl scroll-mt-8 px-4 py-14 sm:px-6 lg:px-8"
        >
          <h2 id="viewer-heading" className="text-2xl font-semibold tracking-tight">
            Embedded viewer
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Run any tool right here. Hit “Preview” on a card to switch.
          </p>

          <Tabs
            value={selected}
            onValueChange={(value) => setSelected(value as ToolId)}
            className="mt-6"
          >
            <TabsList
              aria-label="Choose a tool to preview"
              className="grid h-auto w-full grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-1 sm:grid-cols-4"
            >
              {TOOLS.map((tool) => (
                <TabsTrigger
                  key={tool.id}
                  value={tool.id}
                  className="gap-2 py-1.5 text-xs sm:text-sm"
                >
                  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', tool.accent.dot)} />
                  {tool.name}
                </TabsTrigger>
              ))}
            </TabsList>

            {TOOLS.map((tool) => (
              <TabsContent key={tool.id} value={tool.id} className="mt-4">
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-800 bg-slate-900/60 px-4 py-2.5 text-xs text-slate-400">
                    <span className={cn('font-mono font-medium', tool.accent.text)}>:{tool.port}</span>
                    <span>Local UI at http://127.0.0.1:{tool.port}/</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono">CLI available in devtools/{tool.folder}/</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>Docs inside the app’s Docs tab</span>
                  </div>
                  <div className="h-[780px] max-md:h-[560px]">
                    <iframe
                      src={`http://127.0.0.1:${tool.port}/`}
                      title={`${tool.name} dashboard`}
                      loading="lazy"
                      className="size-full border-0"
                    />
                  </div>
                </div>
              </TabsContent>
            ))}
          </Tabs>

          <p className="mt-4 text-xs text-slate-500">
            Iframes boot each mini-service on first open — give them a moment to warm up. Use “Open
            UI ↗” on a card for a dedicated full-size tab.
          </p>
        </section>

        {/* --------------------------- how the lab is built -------------------------- */}
        <section
          aria-labelledby="build-heading"
          className="mx-auto w-full max-w-6xl px-4 pb-16 pt-2 sm:px-6 lg:px-8"
        >
          <h2 id="build-heading" className="text-2xl font-semibold tracking-tight">
            How the lab is built
          </h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-3">
            {LAB_PRINCIPLES.map((principle) => {
              const PrincipleIcon = principle.icon
              return (
                <Card
                  key={principle.title}
                  className="gap-3 border-slate-800 bg-slate-900/60 py-5"
                >
                  <CardContent className="px-5">
                    <span
                      aria-hidden="true"
                      className="flex size-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/60 text-slate-300"
                    >
                      <PrincipleIcon className="size-4" />
                    </span>
                    <h3 className="mt-3 text-sm font-semibold text-slate-100">{principle.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{principle.body}</p>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </section>
        </>
        )}
      </main>

      {/* ------------------------------- sticky footer ------------------------------ */}
      <footer className="mt-auto border-t border-slate-800/80">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 text-center text-xs leading-relaxed text-slate-500 sm:px-6 lg:px-8">
          <p className="m-0">
            © 2026 Anik Paul · DevTools Lab — EnvLedger · PageProof · QueueLens · RaceBench ·
            CronAtlas · FlagScope · ErrorAtlas · TimeCop · FlakeGuard · BackfillKit · SocketProof ·
            MigrationRehearsal · All MIT
            <span className="mx-1.5 text-slate-600">·</span>
            <a href="/creator" className="font-semibold text-emerald-400 hover:text-emerald-300">
              About creator
            </a>
            <span className="mx-1.5 text-slate-600">·</span>
            <span className="font-mono text-slate-500">7 shipped OSS tools + this lab</span>
          </p>
        </div>
      </footer>
    </div>
  )
}

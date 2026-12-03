import Link from 'next/link'
import creator from '@/lib/creator.data.json'

const primaryLinks = [
  { label: 'Portfolio', href: creator.links.portfolio, hint: 'anik-async.vercel.app' },
  { label: 'Personal blog', href: creator.links.blog, hint: 'Experiences & notes' },
  { label: 'Resume', href: creator.resumePath, hint: 'flowcv.com' },
  { label: 'LinkedIn', href: creator.links.linkedin, hint: 'Professional profile' },
  { label: 'X / Twitter', href: creator.links.x, hint: 'Updates' },
] as const

const moreLinks = [
  { label: 'ORCID', href: creator.links.orcid },
  { label: 'Hugging Face', href: creator.links.huggingface },
  { label: 'Stack Overflow', href: creator.links.stackoverflow },
  { label: 'Credly', href: creator.links.credly },
] as const

export default function CreatorPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="text-sm font-semibold tracking-tight text-emerald-400 hover:text-emerald-300">
            ← DevTools Lab
          </Link>
          <span className="text-xs uppercase tracking-[0.16em] text-slate-500">Creator</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-10 px-4 py-10 sm:px-6 lg:py-14">
        <header className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-400">
            Open-source creator
          </p>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{creator.name}</h1>
          <p className="text-base font-medium text-emerald-300/90">{creator.title}</p>
          <p className="text-sm text-slate-400">{creator.location}</p>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-300">{creator.summary}</p>
        </header>

        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-lg font-semibold">Engineering philosophy</h2>
          {creator.philosophy.split('\n\n').map((para) => (
            <p key={para.slice(0, 48)} className="text-sm leading-relaxed text-slate-300">
              {para}
            </p>
          ))}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">GitHub</h2>
          <p className="text-sm text-slate-400">Projects live across two personal accounts:</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {creator.githubAccounts.map((account) => (
              <li key={account.href}>
                <a
                  href={account.href}
                  target="_blank"
                  rel="noreferrer"
                  className="block space-y-1 rounded-xl border border-slate-800 bg-slate-900/40 p-4 transition hover:border-emerald-500/50"
                >
                  <span className="font-semibold text-emerald-400">{account.handle}</span>
                  <span className="block text-xs text-slate-400">{account.blurb}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Links</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {primaryLinks.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className="block space-y-1 rounded-xl border border-slate-800 bg-slate-900/40 p-4 transition hover:border-emerald-500/50"
                >
                  <span className="font-semibold text-emerald-400">{item.label}</span>
                  <span className="block text-xs text-slate-400">{item.hint}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">How to reach me</h2>
          <div className="flex flex-wrap gap-2">
            <a
              href={`mailto:${creator.email}`}
              className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-emerald-500/50"
            >
              {creator.email}
            </a>
            <a
              href={`mailto:${creator.emailAlt}`}
              className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-emerald-500/50"
            >
              {creator.emailAlt}
            </a>
            {moreLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-emerald-500/50"
              >
                {item.label}
              </a>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Skills</h2>
          <div className="flex flex-wrap gap-2">
            {creator.skills.map((skill) => (
              <span
                key={skill}
                className="rounded-full border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-300"
              >
                {skill}
              </span>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Open-source tools</h2>
          <p className="text-sm text-slate-400">Audits, mocks, docs, commits — developer tooling for real stacks.</p>
          <ul className="space-y-3">
            {creator.ossProjects.map((project) => (
              <li key={project.name} className="space-y-1 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
                <h3 className="font-semibold text-emerald-400">{project.name}</h3>
                <p className="text-sm text-slate-300">{project.blurb}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{creator.devtoolsLab.name}</h2>
          <p className="text-sm text-slate-400">{creator.devtoolsLab.note}</p>
          <a
            href={creator.devtoolsLab.hub}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-xs text-emerald-400 hover:underline"
          >
            {creator.devtoolsLab.hub.replace(/^https?:\/\//, '')}
          </a>
          <ul className="grid gap-3 sm:grid-cols-2">
            {creator.devtoolsLab.tools.map((tool) => (
              <li key={tool.name} className="space-y-1 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
                <span className="font-semibold text-emerald-400">{tool.name}</span>
                <span className="block text-xs text-slate-400">{tool.blurb}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-lg font-semibold">About DevTools Lab</h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Open-source by {creator.name} — twelve independent developer tools with CLI ⇄ UI parity,
            planted-bug fixtures, and CI gates. MIT licensed.
          </p>
          <Link
            href="/"
            className="inline-flex rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:border-emerald-500/50"
          >
            Back to hub
          </Link>
        </section>
      </main>
    </div>
  )
}

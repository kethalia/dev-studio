import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { ArrowRight, BookOpen, FileCode2, GitCommitHorizontal, Network } from 'lucide-react';
import { Action, DialogFrame, Disclosure, SearchField } from '../ui.jsx';
import { skills } from '../../../packages/knowledge/skills.cjs';
import { labels } from './review.jsx';

const short = hash => hash.slice(0, 9);
const when = date => new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function Blank({ title, children, icon: Icon = BookOpen }) {
  return <div className="k-blank"><Icon size={28} aria-hidden="true" /><h3>{title}</h3><p>{children}</p></div>;
}

function skillLabel(report) {
  const skill = report.skill ?? (report.question ? 'question' : 'guide');
  return (skills[skill]?.label ?? skill) + ' v' + (report.version ?? 1);
}

export function Reports({ record, selected, select, cite, disabled, prepare }) {
  const report = record.reports?.[selected];
  const definition = skills[selected];
  return <>
    <div className="controls wrapped k-tools" role="group" aria-label="Report type">
      {Object.entries(skills).filter(([, skill]) => skill.topics).map(([id, skill]) =>
        <Button key={id} aria-pressed={selected === id} onClick={() => select(id)}>{skill.label}</Button>)}
    </div>
    <div className="k-report-action">
      <div>
        <h3>{definition.label}</h3>
        <p>{!record.eligible ? 'There are no supported files for this report.' : definition.description}</p>
      </div>
      {record.eligible > 0 && <Action icon={ArrowRight} className="primary" disabled={disabled} onClick={prepare}>
        {report ? 'Refresh report…' : 'Create report…'}
      </Action>}
    </div>
    {!report && record.eligible > 0 && <p>You’ll review the source files before sending. This report won’t change your guide.</p>}
    {report && report.hash !== record.hash && <p className="k-warning">This report covers an earlier scan.</p>}
    {report && <Guide key={selected + report.date} report={report} cite={cite} />}
  </>;
}

export function Guide({ report, cite }) {
  const [filter, setFilter] = useState('');
  const shown = report.sections.filter(s => [s.title, s.body, s.path, s.topic].join(' ').toLowerCase().includes(filter.toLowerCase()));
  return <div className="k-report">
    <div className="k-meta">{skillLabel(report)} · {labels[report.provider]} · {short(report.hash)} · {when(report.date)} · {report.coverage} {report.coverage === 1 ? 'sample' : 'samples'}</div>
    <p className="k-intro">{report.overview}</p>
    <small>AI used selected files. Open a source link to verify a claim.</small>
    {report.sections.length > 3 && <SearchField value={filter} onValueChange={setFilter} placeholder="Find in this guide" aria-label="Find in this guide" />}
    {!shown.length && <p>No matching sections.</p>}
    {shown.map((s, i) => <article key={i}>
      <div className="k-topic">{s.topic} <span>· {s.basis === 'inferred' ? 'Inferred' : 'Source observation'}</span></div>
      <h3>{s.title}</h3><p>{s.body}</p>
      <Action className="quiet k-cite" icon={FileCode2} onClick={() => cite(report.hash, s)}>{s.path} · L{s.line}</Action>
    </article>)}
  </div>;
}

export function Source({ item, close }) {
  const excerpt = useRef(null);
  useLayoutEffect(() => {
    const active = excerpt.current?.querySelector('[data-active]');
    if (active) active.scrollIntoView({ block: 'center' });
  }, [item]);
  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <DialogFrame id="knowledge-source" title="Source reference" description={item.name + ' · Line ' + item.line + ' · ' + short(item.hash)}>
      <pre ref={excerpt} className="k-source" tabIndex={0} aria-label="Source excerpt">{item.lines.map((line, i) => <span key={i} data-active={i + item.first === item.line || undefined}>
        <b>{i + item.first}</b><code>{line || ' '}</code></span>)}</pre>
      <small>Committed excerpt. Long lines may be shortened and sensitive values masked.</small>
    </DialogFrame>
  </Dialog.Root>;
}

export function Timeline({ record, more, commits, busy, exhausted, earlierAnalyses }) {
  const [history, change] = useState('git');
  const [older, setOlder] = useState([]);
  const analyses = [...record.ledger, ...older];
  const total = record.ledgerTotal ?? analyses.length;
  return <>
    <div className="controls k-tools">
      <Button aria-pressed={history === 'git'} onClick={() => change('git')}>Commits</Button>
      <Button aria-pressed={history === 'analysis'} onClick={() => change('analysis')}>Analysis log · {total}</Button>
    </div>
    {history === 'git' ? <>
      <p>Current branch, following the first parent of each merge.</p>
      {!commits.length && <p className="empty">No commits in this scan.</p>}
      {commits.map(entry => <div key={entry.hash} className="k-commit">
        <GitCommitHorizontal size={17} aria-hidden="true" />
        <div><strong>{entry.subject || 'Untitled commit'}</strong>
          <div className="k-meta">{short(entry.hash)} · {when(entry.date)}{entry.hash === record.report?.hash ? ' · Guide revision' : ''}</div>
          {entry.impact && <p>{entry.impact}</p>}
        </div></div>)}
      {!exhausted && commits.length > 0 && commits.length % 40 === 0 && <Button disabled={busy} onClick={more}>Earlier commits</Button>}
    </> : analyses.length ? <>{analyses.map((entry, i) => <Disclosure key={i}
      label={skillLabel(entry) + ' · ' + short(entry.hash) + ' · ' + when(entry.date) + ' · ' + labels[entry.provider]}>
      <p>{entry.overview}</p>
      {entry.changes.map(c => <p key={c.hash}><strong>{short(c.hash)} · {c.subject}</strong><br />{c.impact}</p>)}
    </Disclosure>)}
      {analyses.length < total && <Button disabled={busy}
        onClick={() => earlierAnalyses(analyses.length, page => setOlder([...older, ...page]))}>Earlier analyses</Button>}
    </> : <Blank title="No saved analysis yet">Saved guides and reports appear here.</Blank>}
  </>;
}

export function MapView({ record, records, repos, choose, busy }) {
  const [active, pick] = useState(0);
  const [filter, setFilter] = useState('');
  const pkg = record.packages[active];
  if (!pkg) return <Blank title="No package map available" icon={Network}>This view reads JavaScript package manifests. Use the guide to explore other architectures.</Blank>;
  const links = pkg.dependencies.map(name => ({
    name, repo: repos.find(r => records[r.directory]?.packages?.some(p => p.name === name))
  })).sort((a, b) => Number(Boolean(b.repo)) - Number(Boolean(a.repo)));
  const visible = links.filter(link => link.name.toLowerCase().includes(filter.toLowerCase()));
  return <div className="k-map">
    <p>Direct runtime and peer dependencies. A matching package name links to a scanned project. Versions may differ.</p>
    {record.packages.length > 1 && <div className="controls wrapped k-tools">{record.packages.map((p, i) =>
      <Button key={p.file} aria-pressed={active === i} onClick={() => { pick(i); setFilter(''); }}>{p.name}</Button>)}</div>}
    {links.length > 8 && <SearchField value={filter} onValueChange={setFilter} aria-label="Filter dependencies" placeholder="Find a dependency" />}
    <div className="k-tree"><strong><Network size={16} />{pkg.name}</strong>
      {visible.map(({ name, repo }) => <div className="k-edge" key={name}>
        {repo ? <Action icon={ArrowRight} disabled={busy} onClick={() => choose(repo.directory)}>
          {name}{name.replace(/^@/, '') !== repo.name && ' · ' + repo.name}
        </Action> : <span>{name}</span>}
      </div>)}
    </div>
    {!visible.length && <p>{links.length ? 'No dependencies match this filter.' : 'This manifest lists no runtime or peer dependencies.'}</p>}
    <small>{pkg.file} · {short(record.hash)}</small>
  </div>;
}

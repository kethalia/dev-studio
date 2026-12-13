import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Tabs } from '@base-ui/react/tabs';
import { ArrowRight, BookOpen, FolderGit2, GitBranch, Layers, ScanLine, ShieldCheck } from 'lucide-react';
import { Action, cleanError, Confirm, Header, SearchField } from '../ui.jsx';
import { Blank, Guide, MapView, Source, Timeline } from './reader.jsx';
import { Review } from './review.jsx';

const stale = (repo, record) => record && repo.head !== record.hash;
function status(repo, record) {
  if (!record) return 'Not scanned';
  if (stale(repo, record)) return 'Scan needed';
  if (!record.eligible) return 'No eligible files';
  if (!record.report) return 'Ready to analyze';
  if (record.next.mode === 'reset') return 'History changed';
  if (record.next.pending) return record.next.pending + ' new';
  return 'Guide saved';
}

export function KnowledgeScreen({ api, repos, active, openProjects }) {
  const [records, setRecords] = useState({});
  const [directory, select] = useState(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [packet, setPacket] = useState(null);
  const [clients, setClients] = useState(null);
  const [source, setSource] = useState(null);
  const [tab, setTab] = useState('guide');
  const [drafts, setDrafts] = useState({});
  const [extra, setExtra] = useState([]);
  const [exhausted, exhaust] = useState(false);
  const stop = useRef(false);
  const key = JSON.stringify(repos.map(r => [r.directory, r.branch, r.remoteKey]));
  const repo = repos.find(r => r.directory === directory) ?? repos[0];
  const identity = JSON.stringify([repo?.directory, repo?.branch, repo?.remoteKey]);
  const question = drafts[identity] ?? '';
  const ask = text => setDrafts(previous => ({ ...previous, [identity]: text }));
  const record = records[repo?.directory];
  const refresh = !record || stale(repo, record);
  const locked = Boolean(busy || loading);

  useEffect(() => {
    if (!active) return;
    let live = true;
    setLoading(true);
    api.list().then(data => { if (live) setRecords(data); })
      .catch(issue => { if (live) setError(cleanError(issue)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [api, key, active]);
  useEffect(() => { setExtra([]); exhaust(false); }, [identity, record?.hash]);
  useEffect(() => {
    if (packet && (repo?.directory !== packet.repo.directory || repo?.branch !== packet.repo.branch || repo?.remoteKey !== packet.repo.remoteKey)) {
      setPacket(null);
      void api.cancel();
    }
  }, [packet, repo, api]);

  function choose(next) {
    select(next); setTab('guide'); setError('');
    window.scrollTo(0, 0);
  }
  async function job(label, work) {
    if (locked) return;
    stop.current = false;
    setBusy(label); setError('');
    try {
      await work();
    } catch (issue) { setError(stop.current ? 'Stopped. Earlier reports are unchanged.' : cleanError(issue)); }
    finally { setBusy(''); }
  }

  function cancel() {
    stop.current = true;
    void api.cancel();
    setPacket(null);
  }

  function scan(targets) {
    void job('Scanning locally…', async () => {
      const failed = [];
      for (const [i, target] of targets.entries()) {
        if (stop.current) break;
        setBusy('Scanning ' + (i + 1) + ' of ' + targets.length + ' · ' + target.name);
        try {
          const saved = await api.execute('scan', target.directory);
          setRecords(all => ({ ...all, [target.directory]: saved }));
        } catch (issue) { if (!stop.current) failed.push(target.name + ' · ' + cleanError(issue)); }
      }
      if (stop.current) setError('Scan stopped. Completed scans are saved on this Mac.');
      else if (failed.length) setError(failed.join('\n'));
    });
  }

  function checkClients() {
    setClients(null);
    void api.providers().then(setClients).catch(() => setClients({
      claude: { label: 'Couldn’t check' }, codex: { label: 'Couldn’t check' }
    }));
  }
  function prepare(query = '', selected) {
    void job('Preparing a local preview…', async () => {
      const preview = await api.execute('prepare', repo.directory, { question: query, selected });
      if (stop.current) return;
      if (!packet) checkClients();
      setPacket({ ...preview, repo });
    });
  }
  function submit(options) {
    void job(options.provider === 'chat' ? 'Checking references…' : 'Analyzing…', async () => {
      const saved = await api.execute('submit', repo.directory, options);
      setRecords(all => ({ ...all, [repo.directory]: saved }));
      setTab(packet.question ? 'ask' : 'guide');
      if (packet.question) ask('');
      setPacket(null);
      window.scrollTo(0, 0);
    });
  }
  function cite(hash, section) {
    void job('Reading source…', async () => {
      const ref = { hash, name: section.path, line: section.line };
      const excerpt = await api.execute('source', repo.directory, ref);
      if (!stop.current) setSource({ ...ref, ...excerpt });
    });
  }
  const visible = repos.filter(r => (r.name + ' ' + r.directory).toLowerCase().includes(filter.toLowerCase()));
  const commits = [...(record?.commits ?? []), ...extra];
  const scanned = repos.filter(r => records[r.directory]).length;
  return <>
    <Header id="knowledge-title" title="Knowledge" description="Explore local projects and build guides with your work AI account.">
      <Action icon={Layers} disabled={locked || !repos.length} onClick={() => scan(repos)}>Scan all locally</Action>
    </Header>
    {!packet && busy && <div className="k-progress" role="status">{busy}<Button onClick={cancel}>Stop</Button></div>}
    {!packet && error && <output className="k-error" role="alert">{error}</output>}
    {loading && !record ? <div className="k-start" role="status"><Blank title="Loading library…">Reading saved project guides on this Mac.</Blank></div> : !repo ? <div className="k-start">
      <Blank title="Add a local project first" icon={FolderGit2}>
        Clone a GitHub or GitLab repository in Projects, or add an existing project folder in Settings.
      </Blank><Button onClick={openProjects}>Open Projects</Button>
    </div> : <div className="k-layout">
      <aside className="k-library">
        <h2>Library <small>{scanned} / {repos.length} scanned</small></h2>
        <SearchField value={filter} onValueChange={setFilter} aria-label="Find a project" placeholder="Find a project" />
        <div className="k-list">
          {visible.map(r => <Button key={r.directory} aria-current={r.directory === repo.directory ? 'true' : undefined}
            title={r.directory} disabled={locked} onClick={() => choose(r.directory)}>
            <FolderGit2 size={16} aria-hidden="true" /><span>{r.name}<small>{status(r, records[r.directory])}</small></span>
          </Button>)}
          {!visible.length && <p>No matching projects.</p>}
        </div>
      </aside>
      <section className="k-page">
        <div className="k-top">
          <div><h2>{repo.name}</h2><div className="k-meta"><GitBranch size={13} />{repo.branch === '(detached)' ? 'No branch selected' : repo.branch} · {repo.head?.slice(0, 9) ?? 'No commit'}</div></div>
          {refresh ? <Action icon={ScanLine} className="primary" disabled={locked} onClick={() => scan([repo])}>
            {record ? 'Scan changes' : 'Scan project'}</Action> :
            <Action icon={BookOpen} className="primary" disabled={locked || !record.eligible} onClick={() => prepare()}>
              {!record.report ? 'Analyze project…' : record.next.pending ? 'Review changes…' : 'Refresh guide…'}</Action>}
        </div>
        {Boolean(repo.behind) && <p className="k-warning">This checkout is behind its upstream. Download changes in Projects to include them.</p>}
        {repo.dirty && <p>Uncommitted edits are excluded.</p>}
        {record && refresh && <p className="k-warning">Showing an earlier scan at {record.hash.slice(0, 9)}. Scan to include the latest local commits.</p>}
        {record?.next.mode === 'reset' && <p className="k-warning">The guide is on a different line of history. Review a new baseline.</p>}
        {!record ? <>
          <div className="k-steps">
            <div><span>01</span><div><h3>Scan this checkout</h3><p>Read the committed file list, package manifests and Git history on this Mac.</p></div></div>
            <div><span>02</span><div><h3>Review what you share</h3><p>Choose source excerpts for Claude Code or Codex. You can also copy a request into an approved work chat.</p></div></div>
            <div><span>03</span><div><h3>Follow the changes</h3><p>Read the guide beside its sources. Revisit new commits as the project evolves.</p></div></div>
          </div>
          <div className="k-private"><ShieldCheck size={17} />Scanning alone sends nothing to an AI provider.</div>
        </> : <>
          <Tabs.Root value={tab} onValueChange={setTab}>
            <Tabs.List className="section-tabs" aria-label="Project knowledge">
              <Tabs.Tab value="guide">Guide</Tabs.Tab><Tabs.Tab value="map">Packages</Tabs.Tab>
              <Tabs.Tab value="history">History</Tabs.Tab><Tabs.Tab value="ask">Ask</Tabs.Tab>
              <Tabs.Indicator className="tab-line" />
            </Tabs.List>
            <Tabs.Panel value="guide">
              {!record.report ? <>
                <div className="k-stats">{[[record.total, 'Tracked entries'], [record.eligible, 'Eligible files'], [record.packages.length, 'JS packages']].map(([n, label]) =>
                  <div key={label}><b>{n.toLocaleString()}</b><small>{label}</small></div>)}</div>
                <div className="k-types">{record.types.map(([name, count]) => <span key={name}>{name} <b>{count}</b></span>)}</div>
                <Blank title={record.eligible ? 'Ready for your first guide' : 'No supported files'}>
                  {record.eligible ? 'Choose Analyze project to review source excerpts and select a work client. Nothing has been sent.' :
                    'You can still read commit history. Binary, generated, private and oversized files are excluded.'}
                </Blank>
              </> : <>
                {record.next.pending > 0 && <p className="k-warning">{record.next.pending} new {record.next.pending === 1 ? 'commit' : 'commits'} since this guide. Review up to 12 at a time.</p>}
                <Guide key={identity + record.report.date} report={record.report} cite={cite} />
              </>}
            </Tabs.Panel>
            <Tabs.Panel value="map"><MapView key={identity + record.hash} records={records} repos={repos} record={record} choose={choose} busy={locked} /></Tabs.Panel>
            <Tabs.Panel value="history"><Timeline key={identity + record.hash} record={record} commits={commits} busy={locked} exhausted={exhausted}
              more={() => job('Reading history…', async () => {
                const earlier = await api.execute('history', repo.directory, { skip: commits.length });
                setExtra([...extra, ...earlier]); exhaust(earlier.length < 40);
              })} /></Tabs.Panel>
            <Tabs.Panel value="ask">
              <h3>Ask about this revision</h3>
              <p>{!record.eligible ? 'There are no eligible files for a cited answer.' : refresh ? 'Scan the latest changes before asking.' :
                'You can review the source files and choose a work client before sending.'}</p>
              <textarea aria-label="Engineering question" maxLength={1000} rows={3} value={question} onChange={e => ask(e.target.value)}
                placeholder="How does an order reach the database? Which parts would change if we added a retry?" />
              <Action icon={ArrowRight} disabled={!question.trim() || refresh || locked || !record.eligible} onClick={() => prepare(question)}>Review question…</Action>
              {record.questions.map((answer) => <div key={answer.date} className="k-answer">
                <h3>{answer.question}</h3><Guide report={answer} cite={cite} />
              </div>)}
            </Tabs.Panel>
          </Tabs.Root>
          <footer className="k-bottom"><small>Saved on this Mac · {record.hash.slice(0, 9)}</small>
            <Confirm trigger="Clear project data…" title="Clear this branch’s knowledge?" disabled={locked} className="quiet destructive-icon"
              description={'Removes local scans, guides, questions and the analysis log for ' + repo.name + ' on ' + repo.branch + '. Your project files stay in place.'}
              destructive action="Clear data" confirm={() => job('Clearing…', async () => {
                await api.execute('forget', repo.directory);
                setRecords(all => ({ ...all, [repo.directory]: null })); ask(''); setTab('guide');
              })} />
          </footer>
        </>}
      </section>
    </div>}
    {packet && <Review key={packet.id} api={api} repo={packet.repo} packet={packet} clients={clients} refresh={checkClients}
      submit={submit} prepare={prepare} busy={busy} error={error} cancel={cancel} close={() => { setError(''); cancel(); }} />}
    {source && <Source item={source} close={() => setSource(null)} />}
  </>;
}

import { useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { Check, Copy, RefreshCw, Send } from 'lucide-react';
import { Action, cleanError, DialogFrame, Disclosure, IconButton, SearchField, TickBox } from '../ui.jsx';

export const labels = { claude: 'Claude Code', codex: 'Codex', chat: 'Copy to chat' };

export function Review({ api, repo, packet, clients, refresh, submit, prepare, close, busy, error, cancel }) {
  const [picked, pick] = useState(null);
  const provider = picked ?? (clients?.claude.available ? 'claude' : clients?.codex.available ? 'codex' : 'chat');
  const [approved, approve] = useState(false);
  const [answer, setAnswer] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, select] = useState(packet.selected);
  const [filter, setFilter] = useState('');
  const [visible, setVisible] = useState(60);
  const matches = packet.choices.filter(name => name.toLowerCase().includes(filter.toLowerCase()));
  const modified = selected.join('\n') !== packet.selected.join('\n');
  const manual = provider === 'chat';
  const disabled = busy || modified || !approved || (!manual && !clients?.[provider]?.available);
  const mode = packet.mode === 'question' ? 'Ask about this project' : packet.mode === 'changes' ?
    'Review ' + packet.count + ' new commit' + (packet.count === 1 ? '' : 's') : 'Review analysis';

  async function copy() {
    try {
      await api.copy(repo.directory, packet.id);
      setNotice('Copied. Paste into your approved work chat, then paste its JSON reply below.');
    } catch (issue) { setNotice(cleanError(issue)); }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogFrame id="knowledge-review" busy={busy} title={mode}
      description={repo.name + ' · ' + packet.hash.slice(0, 9) + ' · ' + packet.selected.length + ' source samples · ' +
        packet.prompt.length.toLocaleString() + ' characters'}>
      {packet.mode === 'reset' && <p className="k-warning">History changed. This creates a fresh guide and retains earlier entries in History.</p>}
      {packet.remaining > 0 && <p>{packet.remaining} more commits will be available in the next review.</p>}
      {packet.question && <p className="k-query">{packet.question}</p>}
      <div className="k-subhead"><strong>Choose a work client</strong>
        <IconButton icon={RefreshCw} label="Check client sign-ins again" disabled={busy || !clients} onClick={() => { approve(false); refresh(); }} />
      </div>
      <div className="k-clients" role="group" aria-label="Analysis client">
        {Object.keys(labels).map(key => <Button key={key} aria-pressed={key === provider}
          disabled={busy || (key !== 'chat' && !clients?.[key].available)}
          onClick={() => { pick(key); setNotice(''); approve(false); }}>
          <strong>{labels[key]}{key === provider && <Check size={14} />}</strong>
          <small>{key === 'chat' ? 'Desktop or browser' : clients?.[key].label ?? 'Checking…'}</small>
        </Button>)}
      </div>
      <p>{manual ? 'Use a signed-in Claude or Codex chat if your organization doesn’t allow command-line access.' :
        'Uses your local CLI’s current account, settings and usage allowance. Dev Studio can’t verify your active organization.'}</p>
      <Disclosure label={'Choose source files · ' + selected.length + ' of ' + packet.choices.length}>
        <p>Choose up to 24 samples. Change reviews also include the previous guide, commit subjects and abbreviated changes. Check the full request before sharing.</p>
        <SearchField value={filter} onValueChange={value => { setFilter(value); setVisible(60); }}
          placeholder="Filter files" aria-label="Filter source files" />
        <div className="k-samples">
          {matches.slice(0, visible).map(name => <label key={name}>
            <TickBox checked={selected.includes(name)} disabled={busy || (!selected.includes(name) && selected.length >= 24)}
              onCheckedChange={on => { approve(false); select(on ? [...selected, name] : selected.filter(item => item !== name)); }} />
            {name}</label>)}
          {matches.length > visible && <Button onClick={() => setVisible(visible + 60)}>Show more files</Button>}
        </div>
        <div className="controls">
          <Button disabled={busy} onClick={() => { select([]); approve(false); }}>Clear selection</Button>
          <Button disabled={!modified || !selected.length || busy} onClick={() => prepare(packet.question, selected)}>Update preview</Button>
        </div>
      </Disclosure>
      <Disclosure label="Read the full request">
        <pre className="k-prompt">{packet.prompt}</pre>
      </Disclosure>
      <p>Content may include confidential code. Automatic filtering can miss secrets. Review the request and your company’s policy.</p>
      <label className="k-approval"><TickBox disabled={busy || modified || !clients} checked={approved} onCheckedChange={on => { pick(provider); approve(on); }} />
        I’ve checked the work account and can share this request with it.</label>
      {modified && <p className="k-warning">Update the preview to use your selection.</p>}
      {manual && <>
        <Action icon={Copy} disabled={disabled} onClick={copy}>Copy request</Action>
        {notice && <p role="status">{notice}</p>}
        <textarea value={answer} onChange={event => setAnswer(event.target.value)} aria-label="JSON reply"
          maxLength={200000} disabled={busy} rows={4} placeholder="Paste the JSON reply from your work chat" />
      </>}
      {error && <p role="alert" className="k-error">{error}</p>}
      <div className="controls dialog-actions">
        {busy ? <><span role="status">{busy}</span><Button onClick={cancel}>Stop</Button></> :
          <><Dialog.Close>Cancel</Dialog.Close>
            <Action icon={manual ? Check : Send} className="primary" disabled={disabled || (manual && !answer.trim())}
              onClick={() => submit({ id: packet.id, provider, response: manual ? answer : undefined })}>
              {manual ? 'Save reply' : 'Send to ' + labels[provider]}
            </Action></>}
      </div>
    </DialogFrame>
  </Dialog.Root>;
}

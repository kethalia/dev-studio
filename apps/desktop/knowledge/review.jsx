import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { Check, Copy, RefreshCw, Send } from 'lucide-react';
import { skills } from '../../../packages/knowledge/skills.cjs';
import { Action, cleanError, DialogFrame, Disclosure, IconButton, SearchField, TickBox } from '../ui.jsx';

export const labels = { claude: 'Claude Code', codex: 'Codex', chat: 'Copy to chat' };

export function Review({ api, repo, packet, clients, refresh, submit, prepare, close, busy, error, cancel }) {
  const [picked, pick] = useState(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const provider = picked ?? (clients?.claude.available ? 'claude' : clients?.codex.available ? 'codex' : 'chat');
  const keepEditing = useRef(null);
  const replyInput = useRef(null);
  useEffect(() => {
    if (confirmClose) keepEditing.current?.focus({ preventScroll: true });
  }, [confirmClose]);
  const [approved, approve] = useState(false);
  const [answer, setAnswer] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, select] = useState(packet.selected);
  const [filter, setFilter] = useState('');
  const [visible, setVisible] = useState(60);
  const matches = packet.choices.filter(name => name.toLowerCase().includes(filter.toLowerCase()));
  const modified = selected.join('\n') !== packet.selected.join('\n');
  const manual = provider === 'chat' && (clients !== null || picked === 'chat');
  const hasDraft = Boolean(answer.trim());
  const disabled = busy || modified || !approved || (!manual && !clients?.[provider]?.available);
  const mode = skills[packet.skill]?.topics ? 'Review ' + skills[packet.skill].label.toLowerCase() :
    packet.mode === 'question' ? 'Ask about this project' : packet.mode === 'changes' ?
    'Review ' + packet.count + ' new commit' + (packet.count === 1 ? '' : 's') : 'Review guide request';

  async function copy() {
    try {
      await api.copy(repo.directory, packet.id);
      setNotice('Copied. Paste into your approved work chat, then paste its JSON reply here.');
      replyInput.current?.focus();
    } catch (issue) { setNotice(cleanError(issue)); }
  }
  return <Dialog.Root open onOpenChange={(open, details) => {
    if (open) return;
    if (busy || hasDraft) {
      details.cancel();
      if (!busy) setConfirmClose(true);
    } else close();
  }}>
    <DialogFrame id="knowledge-review" busy={busy} title={mode}
      description={repo.name + ' · ' + (packet.skill ? skills[packet.skill].label + ' v' + packet.version + ' · ' : '') + packet.hash.slice(0, 9) + ' · ' + packet.selected.length + (packet.selected.length === 1 ? ' source sample · ' : ' source samples · ') +
        packet.prompt.length.toLocaleString() + ' characters'}>
      <div className="k-review-body">
        {packet.mode === 'reset' && <p className="k-warning">History changed. This creates a fresh guide and retains earlier entries in History.</p>}
        {packet.remaining > 0 && <p>{packet.remaining} more {packet.remaining === 1 ? 'commit remains' : 'commits remain'} after this review.</p>}
        {packet.question && <p className="k-query">{packet.question}</p>}
        <div className="k-subhead"><strong>Choose where to send this request</strong>
          <IconButton icon={RefreshCw} label="Check client sign-ins again" disabled={busy || !clients} onClick={() => { approve(false); refresh(); }} />
        </div>
        <div className="k-clients" role="group" aria-label="Analysis client">
          {Object.keys(labels).map(key => <Button key={key} aria-pressed={key === provider}
            disabled={busy || (key !== 'chat' && (!clients?.[key].available || hasDraft))}
            onClick={() => { if (key !== provider) { pick(key); setNotice(''); approve(false); } }}>
            <strong>{labels[key]}{key === provider && <Check size={14} />}</strong>
            <small>{key === 'chat' ? 'Desktop or browser' : clients?.[key].label ?? 'Checking…'}</small>
          </Button>)}
        </div>
        <p>{!clients ? 'Checking Claude Code and Codex sign-ins on this Mac…' : manual ? 'Copy the request to your approved work chat, then paste its JSON reply here.' :
          'Uses your local CLI’s current account, settings and usage allowance. Dev Studio can’t verify your active organization.'}</p>
        <Disclosure label={'Choose source files · ' + selected.length + ' of ' + packet.choices.length}>
          <p>Choose up to 24 samples. Change reviews also include the previous guide, commit subjects and abbreviated changes. Check the full request before sharing.</p>
          <SearchField value={filter} onValueChange={value => { setFilter(value); setVisible(60); }}
            placeholder="Filter files" aria-label="Filter source files" />
          <div className="k-samples">
            {matches.slice(0, visible).map(name => <label key={name}>
              <TickBox checked={selected.includes(name)} disabled={busy || (!selected.includes(name) && selected.length >= 24)}
                onCheckedChange={on => { approve(false); setNotice(''); select(on ? [...selected, name] : selected.filter(item => item !== name)); }} />
              {name}</label>)}
            {!matches.length && <p className="empty">No source files match this filter.</p>}
            {matches.length > visible && <Button onClick={() => setVisible(visible + 60)}>Show more files</Button>}
          </div>
          <div className="controls">
            <Button disabled={busy || !selected.length} onClick={() => { select([]); approve(false); setNotice(''); }}>Clear selection</Button>
            {modified && <Button disabled={busy} onClick={() => select(packet.selected)}>Reset selection</Button>}
            <Button disabled={!modified || !selected.length || busy || hasDraft} onClick={() => prepare(packet.question, selected)}>Update preview</Button>
          </div>
        </Disclosure>
        <Disclosure label={modified ? 'Read previous request' : 'Read the full request'}>
          <pre className="k-prompt">{packet.prompt}</pre>
        </Disclosure>
        <p>Before sharing, check the full request for sensitive code or secrets that filtering missed.</p>
        <label className="k-approval"><TickBox disabled={busy || modified || !clients} checked={approved} onCheckedChange={on => { pick(provider); approve(on); }} />
          I’ve checked the work account and have permission to share this code.</label>
        {modified && <p className="k-warning">{!selected.length ? 'Select at least one source file, or reset the selection.' :
          hasDraft ? 'Reset the file selection to save this reply, or clear the reply to update the preview.' : 'Update the preview to use your selection.'}</p>}
        {manual && <>
          {notice && <p role="status">{notice}</p>}
          <textarea ref={replyInput} id="k-reply" value={answer} onChange={event => { setNotice(''); setAnswer(event.target.value); setConfirmClose(false); }} aria-label="JSON reply"
            maxLength={200000} disabled={busy} rows={4} placeholder="Paste the JSON reply from your work chat" />
        </>}
      </div>
      <div className="k-review-footer">
        {error && !confirmClose && <p role="alert" className="k-error">{error}</p>}
        {confirmClose && hasDraft && <p className="k-warning" role="alert">Closing this review will discard your pasted reply.</p>}
        <div className="controls dialog-actions">
          {busy ? <><span role="status">{busy}</span><Button onClick={cancel}>Stop</Button></> :
            confirmClose && hasDraft ? <>
              <Button ref={keepEditing} onClick={() => { setConfirmClose(false); replyInput.current?.focus(); }}>Keep editing</Button>
              <Button className="destructive-button" onClick={close}>Discard reply</Button>
            </> : <><Dialog.Close>Cancel</Dialog.Close>
              {manual && <Action icon={Copy} className={hasDraft ? '' : 'primary'} disabled={disabled} onClick={copy}>Copy request</Action>}
              {(!manual || hasDraft) && <Action icon={manual ? Check : Send} className="primary" disabled={disabled}
                onClick={() => submit({ id: packet.id, provider, response: manual ? answer : undefined })}>
                {manual ? 'Save reply' : !clients ? 'Checking clients…' : 'Send to ' + labels[provider]}
              </Action>}</>}
        </div>
      </div>
    </DialogFrame>
  </Dialog.Root>;
}

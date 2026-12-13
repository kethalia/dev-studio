import { useRef, useState } from 'react';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Collapsible } from '@base-ui/react/collapsible';
import { Dialog } from '@base-ui/react/dialog';
import { Tooltip } from '@base-ui/react/tooltip';
import { Input } from '@base-ui/react/input';
import { Check, ChevronRight, Info, LoaderCircle, Minus, Search, TriangleAlert, X } from 'lucide-react';

export function cleanError(error) {
  return (error?.message ?? String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

const chapters = {
  'repo-title': 'Workspace　 /　 01', 'update-title': 'Workspace　 /　 02',
  'tool-title': 'Software　 /　 01', 'apps-title': 'Software　 /　 02',
  'node-title': 'Environment　 /　 01', 'shell-title': 'Environment　 /　 02',
  'knowledge-title': 'Workspace　 /　 03', 'settings-title': 'Preferences'
};

export function Header({ id, title, description, children }) {
  return <header className="page-heading">
    <div><div className="eyebrow">{chapters[id]}</div><h1 id={id}>{title}</h1>{description && <p>{description}</p>}</div>
    {children}
  </header>;
}

export function Action({ icon: Icon, children, className = '', ...props }) {
  return <Button className={'with-icon ' + className} type="button" {...props}>
    <Icon size={16} aria-hidden="true" />{children}
  </Button>;
}

export function TooltipLabel({ label, children }) {
  return <Tooltip.Root>
    <Tooltip.Trigger render={children} delay={380} />
    <Tooltip.Portal>
      <Tooltip.Positioner className="tooltip-positioner" sideOffset={6}>
        <Tooltip.Popup className="action-tooltip">{label}</Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>;
}

export function IconButton({ icon: Icon, label, tooltip = label, destructive, ...props }) {
  return <TooltipLabel label={tooltip}>
    <Button className={'icon-button row-icon' + (destructive ? ' destructive-icon' : '')} type="button"
      aria-label={label} focusableWhenDisabled {...props}><Icon size={16} aria-hidden="true" /></Button>
  </TooltipLabel>;
}

export function Feedback({ id, children, busy, failed, dismiss }) {
  const Mark = busy ? LoaderCircle : failed ? TriangleAlert : Info;
  return <output id={id} className="feedback" aria-live="polite" data-failed={failed || undefined}>
    {children && <>
      <Mark size={16} aria-hidden="true" />
      <span>{children}</span>
      {!busy && dismiss && <IconButton label="Dismiss message" icon={X} onClick={dismiss} />}
    </>}
  </output>;
}

export function TickBox({ className = '', indeterminate = false, ...props }) {
  return <Checkbox.Root className={'base-checkbox ' + className} indeterminate={indeterminate} {...props}>
    <Checkbox.Indicator className="base-checkbox-indicator">
      {indeterminate ? <Minus size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
    </Checkbox.Indicator>
  </Checkbox.Root>;
}

export function SearchField({ className = '', value, onValueChange, ...props }) {
  const input = useRef(null);
  return <div className={'search-control ' + className}>
    <Search size={16} aria-hidden="true" />
    <Input ref={input} type="search" value={value} onValueChange={onValueChange} {...props} />
    {value && !props.disabled && <IconButton icon={X} label="Clear search" onClick={() => {
      onValueChange('');
      input.current?.focus();
    }} />}
  </div>;
}

export function Disclosure({ label, className = 'advanced', panelClass = 'advanced-body', children, ...props }) {
  return <Collapsible.Root className={className} {...props}>
    <Collapsible.Trigger className="disclosure-trigger">
      <ChevronRight size={14} aria-hidden="true" />{label}
    </Collapsible.Trigger>
    <Collapsible.Panel className={panelClass + ' disclosure-panel'}>{children}</Collapsible.Panel>
  </Collapsible.Root>;
}

export function DialogFrame({ title, description, id, children, busy, initialFocus, finalFocus }) {
  return <Dialog.Portal>
    <Dialog.Backdrop className="project-dialog-backdrop" />
    <Dialog.Popup id={id} className="project-dialog" initialFocus={initialFocus} finalFocus={finalFocus}>
      <div className="dialog-heading">
        <Dialog.Title>{title}</Dialog.Title>
        <TooltipLabel label="Close dialog">
          <Dialog.Close className="icon-button" disabled={busy} aria-label="Close dialog">
            <X size={16} aria-hidden="true" />
          </Dialog.Close>
        </TooltipLabel>
      </div>
      {description && <Dialog.Description>{description}</Dialog.Description>}
      {children}
    </Dialog.Popup>
  </Dialog.Portal>;
}

export function Confirm({ trigger, renderTrigger, finalFocus, title, description, action, confirm, tooltip, destructive, children, ...props }) {
  const [open, setOpen] = useState(false);
  const cancel = useRef(null);
  const button = <AlertDialog.Trigger {...props}>{trigger}</AlertDialog.Trigger>;
  return <AlertDialog.Root open={open} onOpenChange={setOpen}>
    {renderTrigger ? renderTrigger(() => setOpen(true)) : tooltip ? <TooltipLabel label={tooltip}>{button}</TooltipLabel> : button}
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="project-dialog-backdrop" />
      <AlertDialog.Popup className="project-dialog" initialFocus={cancel} finalFocus={finalFocus}>
        <AlertDialog.Title>{title}</AlertDialog.Title>
        <AlertDialog.Description>{description}</AlertDialog.Description>
        {children}
        <div className="controls dialog-actions">
          <AlertDialog.Close ref={cancel}>Cancel</AlertDialog.Close>
          <Button type="button" className={destructive ? "destructive-button" : "primary"} onClick={() => { setOpen(false); confirm(); }}>{action}</Button>
        </div>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}

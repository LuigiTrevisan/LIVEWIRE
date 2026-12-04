import { useEffect, useId, useRef, useState } from 'react';
import { t } from './i18n';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { AlertTriangle, ChevronDown, MoreVertical, Plus, X } from 'lucide-react';
import { norm } from './format';

/* ---------- Dialog stack: only the topmost dialog answers Escape and Tab ---------- */

const dialogStack: symbol[] = [];
export function useDialogLayer(): () => boolean {
  const token = useRef(Symbol('dialog')).current;
  useEffect(() => {
    dialogStack.push(token);
    return () => { const i = dialogStack.indexOf(token); if (i >= 0) dialogStack.splice(i, 1); };
  }, [token]);
  return () => dialogStack[dialogStack.length - 1] === token;
}

/* ---------- Modal shell ---------- */

export function Modal({ title, kicker, onClose, children, wide }:{
  title:string; kicker:string; onClose:()=>void; children:ReactNode; wide?:boolean;
}){
  const dialogRef=useRef<HTMLDivElement>(null);
  const onCloseRef=useRef(onClose);
  onCloseRef.current=onClose;
  const isTop=useDialogLayer();
  const titleId=useId();
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const prevOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    dialogRef.current?.focus({preventScroll:true});
    const onKey=(e:KeyboardEvent)=>{
      if(!isTop()) return;
      if(e.key==='Escape'){
        // Escape belongs to an open dropdown first.
        if((e.target as HTMLElement|null)?.getAttribute?.('aria-expanded')==='true') return;
        e.preventDefault(); onCloseRef.current(); return;
      }
      if(e.key!=='Tab'||!dialogRef.current) return;
      const nodes=Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(x=>x.getAttribute('aria-hidden')!=='true');
      if(!nodes.length){e.preventDefault();dialogRef.current.focus();return;}
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',onKey,true);
    return ()=>{document.removeEventListener('keydown',onKey,true);document.body.style.overflow=prevOverflow;previous?.focus?.({preventScroll:true});};
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div ref={dialogRef} tabIndex={-1} className={`modal${wide?' modal-wide':''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="modal-head"><span id={titleId}>{title} · {kicker}</span><button type="button" className="icon-button" onClick={onClose} aria-label={t('Close')}><X size={18}/></button></div>
      {children}
    </div>
  </div>;
}

/* ---------- Confirm dialog (replaces window.confirm) ---------- */

export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onCancel }:{
  title:string; message:string; confirmLabel:string; danger?:boolean; onConfirm:()=>void; onCancel:()=>void;
}){
  const dialogRef=useRef<HTMLDivElement>(null);
  const cancelRef=useRef<HTMLButtonElement>(null);
  const onCancelRef=useRef(onCancel);
  onCancelRef.current=onCancel;
  const isTop=useDialogLayer();
  const titleId=useId();
  const messageId=useId();
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    cancelRef.current?.focus({preventScroll:true});
    const onKey=(e:KeyboardEvent)=>{
      if(!isTop()) return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onCancelRef.current();return;}
      if(e.key!=='Tab'||!dialogRef.current)return;
      const nodes=Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes[nodes.length-1]?.focus();}
      else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0]?.focus();}
    };
    document.addEventListener('keydown',onKey,true);
    return ()=>{document.removeEventListener('keydown',onKey,true);previous?.focus?.({preventScroll:true});};
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="modal-backdrop confirm-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onCancel();}}>
    <div ref={dialogRef} className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={messageId}>
      <div className="confirm-icon"><AlertTriangle size={22}/></div>
      <h2 id={titleId} className="confirm-title">{title}</h2>
      <p id={messageId} className="confirm-message">{message}</p>
      <div className="confirm-actions">
        <button ref={cancelRef} type="button" className="ghost-button" onClick={onCancel}>{t('Cancel')}</button>
        <button type="button" className={danger?'danger-button':'primary-button'} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </div>
  </div>;
}

/* ---------- Action menu (per-row Edit / Delete) ---------- */

export interface ActionMenuItem { label:string; onSelect:()=>void; danger?:boolean; }

export function ActionMenu({ items, label }:{ items:ActionMenuItem[]; label:string }){
  const [open,setOpen]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open) return;
    const onDoc=(e:MouseEvent)=>{ if(ref.current&&!ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey=(e:KeyboardEvent)=>{ if(e.key==='Escape') setOpen(false); };
    document.addEventListener('mousedown',onDoc);
    document.addEventListener('keydown',onKey);
    return ()=>{ document.removeEventListener('mousedown',onDoc); document.removeEventListener('keydown',onKey); };
  },[open]);
  return <div className="action-menu" ref={ref}>
    <button type="button" className="small-action" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={()=>setOpen(o=>!o)}>
      <MoreVertical size={15}/>
    </button>
    {open&&<div className="action-menu-list" role="menu">
      {items.map(item=><button key={item.label} type="button" role="menuitem" className={item.danger?'danger-item':''} onClick={()=>{setOpen(false);item.onSelect();}}>{item.label}</button>)}
    </div>}
  </div>;
}

/* ---------- Combobox: searchable dropdown, optional free entry ---------- */

export function Combobox({ value, onChange, options, placeholder, allowFree, id, required, onCreate, createLabel }:{
  value:string; onChange:(v:string)=>void; options:string[]; placeholder?:string; allowFree?:boolean; id?:string; required?:boolean;
  /** When set, typing a name that isn't in `options` offers to create it. */
  onCreate?:(name:string)=>void; createLabel?:string;
}){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(0);
  const ref=useRef<HTMLDivElement>(null);
  const inputRef=useRef<HTMLInputElement>(null);
  const listId=useId();
  const q=norm(query);
  const filtered=options.filter(o=>norm(o).includes(q)).slice(0,60);
  const typed=query.trim().replace(/\s+/g,' ');
  const creatable=Boolean(onCreate&&typed&&!options.some(o=>norm(o)===q))?typed:null;
  const count=filtered.length+(creatable?1:0);
  // Leaving the field with text typed must not silently throw it away.
  const commitRef=useRef<()=>void>(()=>{});
  useEffect(()=>{
    if(!open) return;
    const onDoc=(e:MouseEvent)=>{ if(ref.current&&!ref.current.contains(e.target as Node)){ commitRef.current(); setOpen(false); } };
    document.addEventListener('mousedown',onDoc);
    return ()=>document.removeEventListener('mousedown',onDoc);
  },[open]);
  useEffect(()=>{ setActive(0); },[query,open]);
  useEffect(()=>{
    if(open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({block:'nearest'});
  },[active,open,listId]);
  const select=(v:string)=>{ onChange(v); setOpen(false); setQuery(''); };
  const create=(name:string)=>{ onCreate?.(name); setOpen(false); setQuery(''); };
  commitRef.current=()=>{
    if(!open||allowFree||!typed) return;
    const exact=options.find(o=>norm(o)===q);
    if(exact) select(exact); else if(creatable) create(creatable);
  };
  const choose=(i:number)=>{ if(i<filtered.length) select(filtered[i]); else if(creatable) create(creatable); };
  const onKeyDown=(e:ReactKeyboardEvent<HTMLInputElement>)=>{
    if(e.key==='Escape'&&open){ e.stopPropagation(); setOpen(false); return; }
    if(e.key==='Tab'&&open){ commitRef.current(); return; }
    if(e.key==='ArrowDown'){ e.preventDefault(); if(!open) setOpen(true); else setActive(i=>Math.min(i+1,count-1)); return; }
    if(e.key==='ArrowUp'){ e.preventDefault(); setActive(i=>Math.max(i-1,0)); return; }
    if(e.key==='Enter'&&open&&count>0){ e.preventDefault(); choose(Math.min(active,count-1)); }
  };
  return <div className="combobox" ref={ref}>
    <input
      id={id}
      ref={inputRef}
      value={open?query:value}
      placeholder={placeholder}
      required={required&&!value}
      onChange={e=>{setQuery(e.target.value);setOpen(true);if(allowFree)onChange(e.target.value);}}
      onFocus={e=>{setQuery(allowFree?value:'');setOpen(true);e.currentTarget.select();}}
      onKeyDown={onKeyDown}
      autoComplete="off"
      role="combobox"
      aria-expanded={open}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open&&count?`${listId}-${active}`:undefined}
    />
    <button type="button" className="combobox-toggle" tabIndex={-1} aria-hidden="true" onClick={()=>{setOpen(o=>!o);inputRef.current?.focus();}}><ChevronDown size={16}/></button>
    {open&&<div className="combobox-list" role="listbox" id={listId}>
      {filtered.map((o,i)=><button key={o} id={`${listId}-${i}`} type="button" role="option" aria-selected={o===value} className={`${o===value?'chosen ':''}${i===active?'active':''}`} onMouseEnter={()=>setActive(i)} onClick={()=>select(o)}>{o}</button>)}
      {creatable&&<button id={`${listId}-${filtered.length}`} type="button" role="option" aria-selected={false} className={`combobox-create${active===filtered.length?' active':''}`} onMouseEnter={()=>setActive(filtered.length)} onClick={()=>create(creatable)}>
        <Plus size={14}/>{createLabel??t('Add')} <b>“{creatable}”</b>
      </button>}
      {count===0&&<div className="combobox-empty">{allowFree?t('Keep typing to use a new value.'):t('No match.')}</div>}
    </div>}
  </div>;
}

/* ---------- Chip input: type, press Enter or comma, tap × to remove ---------- */

export function ChipInput({ values, onChange, suggestions, placeholder, label, isNew, id }:{
  id?:string; values:string[]; onChange:(v:string[])=>void; suggestions?:string[]; placeholder?:string; label:string;
  /** Marks names that aren't tracked yet; they'll be added to The Bands on save. */
  isNew?:(name:string)=>boolean;
}){
  const [draft,setDraft]=useState('');
  const listId=useId();
  const add=(raw:string)=>{
    const name=raw.trim();
    if(!name) return;
    if(!values.some(v=>norm(v)===norm(name))) onChange([...values,name]);
    setDraft('');
  };
  return <div className="chip-input">
    {values.map(v=><span className={`chip${isNew?.(v)?' new':''}`} key={v}>{v}{isNew?.(v)&&<em>{t('New')}</em>}<button type="button" aria-label={t('Remove {name}', { name: v })} onClick={()=>onChange(values.filter(x=>x!==v))}><X size={12}/></button></span>)}
    <input
      id={id}
      value={draft}
      list={suggestions?listId:undefined}
      aria-label={label}
      placeholder={values.length?'':placeholder}
      onChange={e=>{
        const v=e.target.value;
        if(v.endsWith(',')) add(v.slice(0,-1)); else setDraft(v);
      }}
      onKeyDown={e=>{
        if(e.key==='Enter'){ e.preventDefault(); add(draft); }
        else if(e.key==='Backspace'&&!draft&&values.length) onChange(values.slice(0,-1));
      }}
      onBlur={()=>add(draft)}
    />
    {suggestions&&<datalist id={listId}>{suggestions.filter(s=>!values.includes(s)).map(s=><option key={s} value={s}/>)}</datalist>}
  </div>;
}

/* ---------- Filter chips (one tappable row instead of stacked dropdowns) ---------- */

export function FilterChips<T extends string>({ value, onChange, options, label }:{
  value:T; onChange:(v:T)=>void; options:{value:T;label:string;count?:number}[]; label:string;
}){
  return <div className="chip-row" role="group" aria-label={label}>
    {options.map(o=><button key={o.value} type="button" className={o.value===value?'on':''} aria-pressed={o.value===value} onClick={()=>onChange(o.value)}>
      {o.label}{o.count!==undefined&&<span>{o.count}</span>}
    </button>)}
  </div>;
}

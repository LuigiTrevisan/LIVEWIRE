import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ChevronDown, MoreVertical, X } from 'lucide-react';

/* ---------- Modal shell ---------- */

export function Modal({ title, kicker, onClose, children, wide }:{
  title:string; kicker:string; onClose:()=>void; children:ReactNode; wide?:boolean;
}){
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{ if(e.key==='Escape') onClose(); };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[onClose]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className={`modal${wide?' modal-wide':''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-head"><span>{kicker}</span><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18}/></button></div>
      {children}
    </div>
  </div>;
}

/* ---------- Confirm dialog (replaces window.confirm) ---------- */

export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onCancel }:{
  title:string; message:string; confirmLabel:string; danger?:boolean; onConfirm:()=>void; onCancel:()=>void;
}){
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{ if(e.key==='Escape') onCancel(); };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[onCancel]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onCancel();}}>
    <div className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="confirm-icon"><AlertTriangle size={22}/></div>
      <h2 className="confirm-title">{title}</h2>
      <p className="confirm-message">{message}</p>
      <div className="confirm-actions">
        <button type="button" className="ghost-button" onClick={onCancel}>Cancel</button>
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

/* ---------- Combobox: searchable dropdown with free entry ---------- */

export function Combobox({ value, onChange, options, placeholder, allowFree, id }:{
  value:string; onChange:(v:string)=>void; options:string[]; placeholder?:string; allowFree?:boolean; id?:string;
}){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const ref=useRef<HTMLDivElement>(null);
  const inputRef=useRef<HTMLInputElement>(null);
  const filtered=options.filter(o=>o.toLowerCase().includes(query.toLowerCase())).slice(0,40);
  useEffect(()=>{
    if(!open) return;
    const onDoc=(e:MouseEvent)=>{ if(ref.current&&!ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown',onDoc);
    return ()=>document.removeEventListener('mousedown',onDoc);
  },[open]);
  const select=(v:string)=>{ onChange(v); setOpen(false); setQuery(''); };
  return <div className="combobox" ref={ref}>
    <input
      id={id}
      ref={inputRef}
      value={open?query:value}
      placeholder={placeholder}
      onChange={e=>{setQuery(e.target.value);setOpen(true);if(allowFree)onChange(e.target.value);}}
      onFocus={()=>{setQuery('');setOpen(true);}}
      onKeyDown={e=>{ if(e.key==='Escape'){setOpen(false);} if(e.key==='Enter'&&open&&filtered.length>0){e.preventDefault();select(filtered[0]);} }}
      autoComplete="off"
      role="combobox"
      aria-expanded={open}
      aria-autocomplete="list"
    />
    <button type="button" className="combobox-toggle" tabIndex={-1} aria-hidden="true" onClick={()=>{setOpen(o=>!o);inputRef.current?.focus();}}><ChevronDown size={14}/></button>
    {open&&<div className="combobox-list" role="listbox">
      {filtered.map(o=><button key={o} type="button" role="option" aria-selected={o===value} className={o===value?'chosen':''} onClick={()=>select(o)}>{o}</button>)}
      {filtered.length===0&&<div className="combobox-empty">{allowFree?'Type to enter a new value.':'No matches.'}</div>}
    </div>}
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { t, tn } from './i18n';
import { Plus, Save } from 'lucide-react';
import type { Artist, ArtistStatus } from './types';
import { Modal } from './components';
import { api } from './api';
import type { MbArtist } from './music';
import { useDebounced } from './useDebounced';
import { genreLine, imageUrl, lifeLine, type BandProfile } from './bandProfile';
import { fetchProfile } from './bandLookup';

export interface ArtistFormValues { name:string; genre:string; status:ArtistStatus; priority:number; notes:string; mbid:string|null; profile:BandProfile|null; }

const STATUS_OPTIONS:{ value:ArtistStatus; label:string }[]=[
  { value:'want', get label(){ return t('On the list'); } },
  { value:'ticketed', get label(){ return t('Ticket secured'); } },
  { value:'attended', get label(){ return t('Seen live'); } },
];

export function ArtistFormModal({ artist, onClose, onSubmit, busy }:{
  artist:Artist|null;
  onClose:()=>void;
  onSubmit:(values:ArtistFormValues)=>Promise<void>;
  busy:boolean;
}){
  const [name,setName]=useState(artist?.name??'');
  const [genre,setGenre]=useState(artist?.genre??'Unclassified');
  const [status,setStatus]=useState<ArtistStatus>(artist?.status??'want');
  const [priority,setPriority]=useState(artist?.priority??3);
  const [notes,setNotes]=useState(artist?.notes??'');
  const [error,setError]=useState('');
  const isEdit=Boolean(artist);
  const [mbid,setMbid]=useState<string|null>(artist?.mbid??null);
  const [profile,setProfile]=useState<BandProfile|null>(artist?.profile??null);
  const [loadingProfile,setLoadingProfile]=useState(false);
  // The genre stays MusicBrainz's to fill in until it is typed by hand.
  const genreTyped=useRef(Boolean(artist&&artist.genre&&artist.genre!=='Unclassified'));

  const typed=useRef(false);
  const [focused,setFocused]=useState(false);
  const [hits,setHits]=useState<MbArtist[]>([]);
  const [note,setNote]=useState('');
  const q=useDebounced(name.trim(),600);
  useEffect(()=>{
    if(!typed.current||q.length<2){setHits([]);return;}
    let live=true;
    api.music({kind:'artists',q}).then(r=>{if(live&&'artists' in r){setHits(r.artists);setNote('');}})
      .catch(e=>{if(live){setHits([]);setNote(e instanceof Error?e.message:t('Music lookup is not available right now.'));}});
    return ()=>{live=false;};
  },[q]);
  const pick=(a:MbArtist)=>{
    typed.current=false;setName(a.name);setHits([]);setFocused(false);
    if(a.genre&&!genreTyped.current)setGenre(a.genre);
    setMbid(a.mbid);setProfile(null);setLoadingProfile(true);
    fetchProfile(a.mbid)
      .then(p=>{setProfile(p);const g=genreLine(p);if(g&&!genreTyped.current)setGenre(g);})
      .catch(e=>setNote(e instanceof Error?t(e.message):t('Music lookup is not available right now.')))
      .finally(()=>setLoadingProfile(false));
  };
  const current=profile?.members.filter(m=>m.current)??[];

  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    setError('');
    if(!name.trim()){setError(t('Artist name is required.'));return;}
    await onSubmit({name:name.trim(),genre:genre.trim()||'Unclassified',status,priority,notes:notes.trim(),mbid,profile});
  };

  return <Modal title={isEdit?t('Edit band'):t('Add a band')} kicker={isEdit?t('EDIT BAND FILE'):t('NEW BAND FILE')} onClose={onClose}>
    <form onSubmit={e=>{void submit(e);}}>
      <h2 className="modal-title">{isEdit?t('Edit band'):t('Add a band')}</h2>
      <label className="form-label">{t('BAND NAME *')}
        <span className="suggest-wrap">
          <input required autoFocus value={name} autoComplete="off" onFocus={()=>setFocused(true)} onBlur={()=>window.setTimeout(()=>setFocused(false),150)}
            onChange={e=>{typed.current=true;setFocused(true);setName(e.target.value);if(mbid&&!isEdit){setMbid(null);setProfile(null);}}} placeholder={t('e.g. Boris')}/>
          {focused&&hits.length>0&&<ul className="suggest" role="listbox">
            {hits.map(a=><li key={a.mbid}><button type="button" role="option" aria-selected="false" onMouseDown={e=>e.preventDefault()} onClick={()=>pick(a)}><strong>{a.name}</strong><small>{[a.hint,a.country,a.genre].filter(Boolean).join(' · ')||' '}</small></button></li>)}
          </ul>}
        </span>
        {note&&<span className="muted-note small" role="status">{note}</span>}
      </label>
      {(loadingProfile||profile)&&<div className="band-found" aria-live="polite">
        {loadingProfile?<span className="muted-note small">{t('Getting the band’s details…')}</span>:profile&&<>
          {profile.image?<img src={imageUrl(profile.image,160)} alt="" loading="lazy"/>:<span className="band-found-blank" aria-hidden="true"/>}
          <span>
            <b>{[lifeLine(profile),profile.disambiguation].filter(Boolean).join(' · ')||t('Found on MusicBrainz')}</b>
            {current.length>0&&<small>{current.slice(0,5).map(m=>m.name).join(', ')}{current.length>5?` ${t('and {n} more',{n:current.length-5})}`:''}</small>}
            {profile.members.length>current.length&&<small>{tn(profile.members.length-current.length,'{n} past member','{n} past members')}</small>}
          </span>
        </>}
      </div>}
      <label className="form-label">{t('GENRE')}
        <input value={genre} onChange={e=>{genreTyped.current=true;setGenre(e.target.value);}} placeholder={t('e.g. Experimental Rock')}/>
      </label>
      <div className="form-label">{t('STATUS')}
        <div className="status-choices">
          {STATUS_OPTIONS.map(s=><button key={s.value} type="button" className={status===s.value?'chosen':''} onClick={()=>setStatus(s.value)}>{s.label}</button>)}
        </div>
      </div>
      <label className="form-label">{t('PRIORITY ({n}/5)', { n: priority })}
        <input type="range" min="1" max="5" step="1" value={priority} onChange={e=>setPriority(Number(e.target.value))}/>
      </label>
      <label className="form-label">{t('PERSONAL NOTES')}
        <textarea rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder={t('Why do you want to see them? Anything worth remembering…')}/>
      </label>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>
        {busy?t('Saving…'):isEdit?<><Save size={16}/> {t('SAVE CHANGES')}</>:<><Plus size={16}/> {t('ADD TO THE LIST')}</>}
      </button>
    </form>
  </Modal>;
}

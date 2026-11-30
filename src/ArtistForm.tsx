import { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import type { Artist, ArtistStatus } from './types';
import { Modal } from './components';

export interface ArtistFormValues { name:string; genre:string; status:ArtistStatus; priority:number; notes:string; }

const STATUS_OPTIONS:{ value:ArtistStatus; label:string }[]=[
  { value:'want', label:'On the list' },
  { value:'ticketed', label:'Ticket secured' },
  { value:'attended', label:'Seen live' },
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

  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    setError('');
    if(!name.trim()){setError('Artist name is required.');return;}
    await onSubmit({name:name.trim(),genre:genre.trim()||'Unclassified',status,priority,notes:notes.trim()});
  };

  return <Modal title={isEdit?'Edit band':'Add a band'} kicker={isEdit?'EDIT BAND FILE':'NEW BAND FILE'} onClose={onClose}>
    <form onSubmit={e=>{void submit(e);}}>
      <h2 className="modal-title">{isEdit?'Edit band':'Add a band'}</h2>
      <div className="modal-sub">{isEdit?'Update the band file.':'Add a band to your collection.'}</div>
      <label className="form-label">BAND NAME *
        <input required autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Boris"/>
      </label>
      <label className="form-label">GENRE
        <input value={genre} onChange={e=>setGenre(e.target.value)} placeholder="e.g. Experimental Rock"/>
      </label>
      <div className="form-label">STATUS
        <div className="status-choices">
          {STATUS_OPTIONS.map(s=><button key={s.value} type="button" className={status===s.value?'chosen':''} onClick={()=>setStatus(s.value)}>{s.label}</button>)}
        </div>
      </div>
      <label className="form-label">PRIORITY ({priority}/5)
        <input type="range" min="1" max="5" step="1" value={priority} onChange={e=>setPriority(Number(e.target.value))}/>
      </label>
      <label className="form-label">PERSONAL NOTES
        <textarea rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Why do you want to see them? Anything worth remembering…"/>
      </label>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>
        {busy?'Saving…':isEdit?<><Save size={16}/> SAVE CHANGES</>:<><Plus size={16}/> ADD TO THE LIST</>}
      </button>
    </form>
  </Modal>;
}

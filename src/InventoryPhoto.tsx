import { useEffect, useRef, useState } from 'react'
import { Package, X } from 'lucide-react'
import { configuredApiUrl } from './api'
export function InventoryPhoto({token,id,photoKey,name,loadIfUnknown=false,expandable=false}:{token:string;id:string;photoKey?:string|null;name:string;loadIfUnknown?:boolean;expandable?:boolean}) {
  const [url,setUrl]=useState('')
  const viewer=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    if(!photoKey&&!loadIfUnknown)return
    const controller=new AbortController();let objectUrl=''
    void fetch(`${configuredApiUrl}/api/inventory/parts/${id}/photo`,{headers:{Authorization:`Bearer ${token}`},signal:controller.signal}).then(async response=>{
      if(!response.ok)throw new Error('Photo unavailable')
      const blob=await response.blob();if(controller.signal.aborted)return
      objectUrl=URL.createObjectURL(blob);setUrl(objectUrl)
    }).catch(()=>{})
    return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)}
  },[token,id,photoKey,loadIfUnknown])
  if(!url)return <Package aria-hidden="true" size={32}/>
  const thumbnail=<img className="inventory-photo" src={url} alt={name}/>
  if(!expandable)return thumbnail
  return <>
    <button type="button" className="inventory-photo-expand" aria-label={`View full photo: ${name}`} aria-haspopup="dialog" onClick={()=>viewer.current?.showModal()}>
      {thumbnail}<svg className="inventory-photo-expand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>
    </button>
    <dialog ref={viewer} className="inventory-photo-viewer" aria-label={`Photo: ${name}`} data-disable-swipe-back onCancel={event=>{event.preventDefault();event.stopPropagation();viewer.current?.close()}}>
      <button type="button" aria-label="Close photo" data-inventory-photo-close autoFocus onClick={()=>viewer.current?.close()}><X size={24} aria-hidden="true"/></button>
      <img src={url} alt={name}/>
    </dialog>
  </>
}

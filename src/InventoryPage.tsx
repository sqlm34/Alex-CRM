import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Minus, Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Upload, X } from 'lucide-react'
import { Sheet } from './crmUi'
import { shortDay } from './crmDates'
import { callDate } from '../shared/receptionist-calendar'
import { inventoryNumber, inventoryMoney, type InventoryPart } from '../shared/inventory'
import { inventoryRequest } from './inventoryApi'
import { InventoryInvoice, type InventoryInvoiceHandle } from './InventoryInvoice'
import { InventoryPhoto } from './InventoryPhoto'
import { inventoryPhoto } from './prepareInventoryPhoto'
import { hasNativePartsPhoto, pickPartsPhoto } from './partsPhoto'
import { InventoryPurchaseFields } from './InventoryPurchaseFields'
import { newPurchase, purchasePayload } from '../shared/inventoryPurchase'
import './InventoryPage.css'

const blank = () => ({id:crypto.randomUUID() as string,name:'',part_number:'',brand:'',location:'',models:'',notes:'',low_stock:1})
type PartForm = ReturnType<typeof blank>
export function InventoryPage({token}: {token:string}) {
  const [parts,setParts] = useState<InventoryPart[]>([])
  const [search,setSearch] = useState(''), [stock,setStock] = useState('all'), [sort,setSort] = useState('name')
  const [brandFilter,setBrandFilter]=useState(''),[supplierFilter,setSupplierFilter]=useState(''),[purchaseDate,setPurchaseDate]=useState('')
  const [filterOpen,setFilterOpen]=useState(false),[moving,setMoving]=useState(false)
  const [error,setError] = useState(''), [busy,setBusy] = useState(false), [loading,setLoading] = useState(true)
  const [form,setForm] = useState<PartForm | null>(null), [editing,setEditing] = useState(false)
  const [pendingPhoto,setPendingPhoto]=useState<Blob|null>(null)
  const invoiceScan=useRef<InventoryInvoiceHandle>(null)
  const [invoiceReview,setInvoiceReview]=useState(false)
  const [selected,setSelected] = useState<InventoryPart | null>(null)
  const [detail,setDetail] = useState<{batches:{id:string;supplier:string;purchase_date:string;quantity:number;remaining:number;total_cents:string}[];movements:{id:string;kind:string;quantity:number;reason:string;created_at:string}[]} | null>(null)
  const [movement,setMovement] = useState('stock_in'), [quantity,setQuantity] = useState(1), [reason,setReason] = useState('')
  const [purchase,setPurchase]=useState(newPurchase),[initialStock,setInitialStock]=useState(true)
  const dialog = useRef<HTMLDialogElement>(null)
  const photoPicker=useRef<HTMLInputElement>(null),cameraPicker=useRef<HTMLInputElement>(null)
  const requestId = useRef(crypto.randomUUID())
  const locked = useRef(false)
  const reload = useCallback(async (signal?:AbortSignal) => {
    const data = await inventoryRequest<{parts:InventoryPart[]}>(token,'/parts',{signal})
    if (!signal?.aborted) { setParts(data.parts); setLoading(false) }
  },[token])
  useEffect(() => {
    const controller=new AbortController()
    // reload updates state only after its fetch completes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload(controller.signal).catch(e => { if (!controller.signal.aborted) { setError(e.message);setLoading(false) } })
    return () => controller.abort()
  },[reload])
  const modalOpen=!!form || !!selected
  useEffect(() => {
    if (!modalOpen) return
    const element=dialog.current; element?.showModal()
    return () => element?.close()
  },[modalOpen])
  useEffect(() => {
    if (!selected) return
    const controller=new AbortController()
    void inventoryRequest<NonNullable<typeof detail>>(token,`/parts/${selected.id}`,{signal:controller.signal}).then(data => { if (!controller.signal.aborted) setDetail(data) }).catch(e => {if(!controller.signal.aborted)setError(e.message)})
    return () => controller.abort()
  },[selected,token])
  async function action(fn:()=>Promise<void>) {
    if(locked.current)return
    locked.current=true;setBusy(true);setError('')
    try {await fn();await reload()} catch(e){setError(e instanceof Error?e.message:'Unable to save')}
    finally{locked.current=false;setBusy(false)}
  }
  function close(){if(busy)return;setForm(null);setSelected(null);setDetail(null);setError('');setInvoiceReview(false)}
  async function uploadPhoto(file:File){
    if(!selected&&!form)return
    if(form&&!editing){
      await invoiceScan.current?.scan(file)
      if(photoPicker.current)photoPicker.current.value=''
      if(cameraPicker.current)cameraPicker.current.value=''
      return
    }
    const image=await inventoryPhoto(file)
    if(form){setPendingPhoto(image);return}
    if(!selected)return
    await inventoryRequest(token,`/parts/${selected.id}/photo`,{method:'POST',body:image,headers:{'Content-Type':image.type}})
    setSelected(null)
  }
  function choosePhoto(source:'camera'|'gallery'){
    if(!hasNativePartsPhoto()){(source==='camera'?cameraPicker:photoPicker).current?.click();return}
    void action(async()=>{const file=await pickPartsPhoto(source);if(file)await uploadPhoto(file)})
  }
  const visible=parts.filter(p => (`${p.name} ${p.part_number} ${p.brand} ${p.suppliers}`.toLowerCase().includes(search.toLowerCase()) || !!inventoryNumber(search) && inventoryNumber(p.part_number).includes(inventoryNumber(search))) && (!brandFilter||p.brand===brandFilter) && (!supplierFilter||p.suppliers.split(', ').includes(supplierFilter)) && (!purchaseDate||p.purchase_dates?.includes(purchaseDate)) && (stock==='all' || stock==='low' && Number(p.quantity)<=p.low_stock || stock==='in' && Number(p.quantity)>0 || stock==='out' && !Number(p.quantity)))
    .sort((a,b)=>sort==='value'?Number(b.value_cents)-Number(a.value_cents):sort==='quantity'?Number(b.quantity)-Number(a.quantity):sort==='date'?(b.last_purchase||'').localeCompare(a.last_purchase||''):sort==='recent'?(b.created_at||'').localeCompare(a.created_at||''):sort==='number'?a.part_number.localeCompare(b.part_number):a.name.localeCompare(b.name))
  const filtered=!!(brandFilter||supplierFilter||purchaseDate)||sort!=='name',lowCount=parts.filter(p=>Number(p.quantity)<=p.low_stock).length
  return <section className="inventory-page">
    <header className="page-title"><h1><small>{parts.length} parts, {parts.reduce((n,p)=>n+Number(p.quantity),0)} units, {inventoryMoney(parts.reduce((n,p)=>n+Number(p.value_cents),0))}</small>Inventory</h1><button type="button" className="ui-icon" aria-label="Refresh inventory" title="Refresh" disabled={busy} onClick={()=>void action(async()=>{})}><RefreshCw size={20}/></button><button type="button" className="ui-btn small" onClick={()=>{setEditing(false);setForm(blank());setPendingPhoto(null);setError('');setPurchase(newPurchase());setInitialStock(true);requestId.current=crypto.randomUUID()}}><Plus size={18}/> Add part</button></header>
    <InventoryInvoice token={token} onImported={reload} parts={parts}/>
    <div className="client-search-row"><label className="ui-find"><Search size={20}/><input type="search" aria-label="Search inventory" placeholder="Part number, name, brand or supplier" value={search} onChange={e=>setSearch(e.target.value)}/></label><button type="button" className={`ui-icon${filtered?' on':''}`} aria-label="Filter and sort" title="Filter and sort" onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={22}/></button></div>
    <div className="ui-seg" role="group" aria-label="Stock filter">{([['all','All'],['in','In stock'],['low',`Low ${lowCount||''}`],['out','Out']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={stock===value} onClick={()=>setStock(value)}>{label}</button>)}</div>
    {filterOpen&&<Sheet title="Filter and sort" onClose={()=>setFilterOpen(false)} footer={<><button type="button" className="ui-btn" onClick={()=>{setBrandFilter('');setSupplierFilter('');setPurchaseDate('');setSort('name')}}>Reset</button><button type="button" className="ui-btn go" onClick={()=>setFilterOpen(false)}>Show {visible.length}</button></>}>
      <label>Brand<select aria-label="Filter brand" value={brandFilter} onChange={e=>setBrandFilter(e.target.value)}><option value="">All brands</option>{[...new Set(parts.map(p=>p.brand).filter(Boolean))].sort().map(b=><option key={b}>{b}</option>)}</select></label>
      <label>Supplier<select aria-label="Filter supplier" value={supplierFilter} onChange={e=>setSupplierFilter(e.target.value)}><option value="">All suppliers</option>{[...new Set(parts.flatMap(p=>p.suppliers.split(', ')).filter(Boolean))].sort().map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Purchase date<input type="date" value={purchaseDate} onChange={e=>setPurchaseDate(e.target.value)}/></label>
      <label>Sort by<select aria-label="Sort parts" value={sort} onChange={e=>setSort(e.target.value)}><option value="name">Name</option><option value="number">Part number</option><option value="recent">Recently added</option><option value="quantity">Quantity</option><option value="value">Value</option><option value="date">Latest purchase</option></select></label>
    </Sheet>}
    {error && !modalOpen && <p role="alert">{error}</p>}{loading && <p role="status">Loading...</p>}
    <div className="inventory-list ui-items">{visible.map(part=><button className="ui-item inventory-part" type="button" key={part.id} onClick={()=>{setSelected(part);setDetail(null);setMoving(false);setMovement('stock_in');setQuantity(1);setPurchase(newPurchase());setReason('');requestId.current=crypto.randomUUID()}}><InventoryPhoto key={part.photo_key||part.id} token={token} id={part.id} photoKey={part.photo_key} name={part.name}/><span><strong>{part.name}</strong><small>{part.brand} {part.part_number}</small><small>{part.suppliers}</small></span><span className="inventory-part-stock"><b>{part.quantity}</b><small>{inventoryMoney(part.value_cents)}</small>{Number(part.quantity)<=part.low_stock && <span className={`ui-tag ${Number(part.quantity)?'warn':'owe'}`}>{Number(part.quantity)?'Low':'Out'}</span>}</span></button>)}</div>
    {!loading&&!visible.length&&<p className="ui-none">No parts found</p>}
    {modalOpen&&<dialog ref={dialog} className="inventory-dialog" onCancel={e=>{if(busy)e.preventDefault();else close()}}><header><h2>{form?(editing?'Edit part':'Add part'):selected?.name}</h2><button type="button" className="ui-icon" aria-label="Close" title="Close" disabled={busy} onClick={close}><X size={20}/></button></header>
      {error&&<p role="alert">{error}</p>}
      <input ref={photoPicker} type="file" hidden accept="image/*" onChange={e=>{const file=e.target.files?.[0];if(file)void action(()=>uploadPhoto(file))}}/><input ref={cameraPicker} type="file" hidden accept="image/*" capture="environment" onChange={e=>{const file=e.target.files?.[0];if(file)void action(()=>uploadPhoto(file))}}/>
      {form&&<div className="ui-row"><button type="button" className="ui-btn" disabled={busy} onClick={()=>choosePhoto('camera')}><Camera size={18}/> Camera</button><button type="button" className="ui-btn" disabled={busy} onClick={()=>choosePhoto('gallery')}><Upload size={18}/>{editing?'Product photo':busy?'Recognizing...':'Scan photo or screenshot'}</button>{pendingPhoto&&<span role="status">Photo ready</span>}</div>}
      {form&&!editing&&<InventoryInvoice token={token} parts={parts} scanRef={invoiceScan} onBusyChange={setBusy} onReviewChange={setInvoiceReview} onImported={async()=>{setForm(null);setInvoiceReview(false);await reload()}}/>}
      {form&&!invoiceReview&&<form className="inventory-part-form" onSubmit={e=>{e.preventDefault();void action(async()=>{await inventoryRequest(token,editing?`/parts/${form.id}`:'/parts',{method:editing?'PUT':'POST',body:JSON.stringify({...form,...(!editing&&initialStock?{purchase:purchasePayload(purchase),requestId:requestId.current}:{})})});if(pendingPhoto)await inventoryRequest(token,`/parts/${form.id}/photo`,{method:'POST',body:pendingPhoto,headers:{'Content-Type':pendingPhoto.type}});setPendingPhoto(null);setForm(null)})}}>
        {(['name','part_number','brand','location','models','notes'] as const).map(key=><label key={key}>{({name:'Part name',part_number:'Part number',brand:'Brand',location:'Storage location',models:'Compatible models',notes:'Notes'})[key]}<input required={key==='name'||key==='part_number'} value={form[key]} maxLength={key==='notes'?2000:key==='models'?1000:100} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
        <label>Low stock threshold<input type="number" min="0" max="100000" required value={form.low_stock} onChange={e=>setForm({...form,low_stock:Number(e.target.value)})}/></label>{!editing&&<><label className="inventory-review-check"><input type="checkbox" checked={initialStock} onChange={e=>setInitialStock(e.target.checked)}/>Add initial purchase</label>{initialStock&&<InventoryPurchaseFields value={purchase} onChange={setPurchase} suppliers={parts.flatMap(p=>p.suppliers.split(', '))}/>}</>}<button type="submit" className="ui-btn go" disabled={busy}>{busy?'Saving...':'Save part'}</button>
      </form>}
      {selected&&<><p className="ui-none">{selected.brand} {selected.part_number}</p><div className="inventory-product-photo"><InventoryPhoto key={selected.photo_key||selected.id} token={token} id={selected.id} photoKey={selected.photo_key} name={selected.name} expandable/></div>
        <dl className="receptionist-metrics inventory-numbers"><div><dt>In stock</dt><dd>{selected.quantity} units</dd></div><div><dt>Value</dt><dd>{inventoryMoney(selected.value_cents)}</dd></div>{Number(selected.quantity)>0&&<div><dt>Average unit cost</dt><dd>{inventoryMoney(Number(selected.value_cents)/Number(selected.quantity))}</dd></div>}{selected.last_purchase&&<div><dt>Last purchase</dt><dd>{shortDay(selected.last_purchase.slice(0,10),callDate())}</dd></div>}</dl>
        <div className="ui-row inventory-actions"><button type="button" className="ui-btn" aria-pressed={moving&&movement==='stock_in'} disabled={busy} onClick={()=>{setMovement('stock_in');setMoving(true);requestId.current=crypto.randomUUID()}}><Plus size={18}/> Add</button><button type="button" className="ui-btn" aria-pressed={moving&&movement!=='stock_in'} disabled={busy} onClick={()=>{setMovement('damaged');setMoving(true);requestId.current=crypto.randomUUID()}}><Minus size={18}/> Remove</button><button type="button" className="ui-btn" disabled={busy} onClick={()=>{setForm(selected);setPendingPhoto(null);setEditing(true);setSelected(null)}}><Pencil size={18}/> Edit</button></div>
        {moving&&<form onSubmit={e=>{e.preventDefault();void action(async()=>{
          await inventoryRequest(token,'/movements',{method:'POST',body:JSON.stringify({requestId:requestId.current,partId:selected.id,action:movement,quantity,reason,confirmed:true,...(movement==='stock_in'?purchasePayload(purchase):{})})})
          setSelected(null);setDetail(null)
        })}}><h3>{movement==='stock_in'?'Add stock':'Remove from stock'}</h3>{movement!=='stock_in'&&<label>Why<select value={movement} onChange={e=>{setMovement(e.target.value);requestId.current=crypto.randomUUID()}}><option value="damaged">Damaged / Discarded</option><option value="adjustment">Adjustment - remove stock</option></select></label>}
          {movement==='stock_in'?<InventoryPurchaseFields value={purchase} onChange={setPurchase} suppliers={parts.flatMap(p=>p.suppliers.split(', '))}/>:<label>Quantity<input type="number" min="1" max="100000" required value={quantity} onChange={e=>setQuantity(Number(e.target.value))}/></label>}
          <label>Reason<input value={reason} maxLength={500} required={movement!=='stock_in'} onChange={e=>setReason(e.target.value)}/></label><button type="submit" className="ui-btn go" disabled={busy}>{busy?'Saving...':'Confirm movement'}</button></form>}
        {selected.location&&<p className="ui-line"><span>{selected.location}<small>Storage location</small></span></p>}{selected.models&&<p className="ui-line"><span>{selected.models}<small>Compatible models</small></span></p>}{selected.notes&&<p className="ui-line"><span>{selected.notes}<small>Notes</small></span></p>}
        <div className="ui-row"><button type="button" className="ui-btn" disabled={busy} onClick={()=>choosePhoto('camera')}><Camera size={18}/> Take photo</button><button type="button" className="ui-btn" disabled={busy} onClick={()=>choosePhoto('gallery')}><Upload size={18}/> Choose photo</button></div>
        <h3>Purchases</h3>{detail?.batches.map(b=><p className="ui-line" key={b.id}><span>{b.supplier}<small>{shortDay(b.purchase_date.slice(0,10),callDate())}, {b.remaining} of {b.quantity} left</small></span><b>{inventoryMoney(b.total_cents)}</b></p>)}
        <details className="inventory-history"><summary>Stock history</summary>{detail?.movements.map(m=><p className="ui-line" key={m.id}><span>{m.kind.replaceAll('_',' ')}{m.reason?`, ${m.reason}`:''}<small>{new Date(m.created_at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})}</small></span><b>{m.quantity}</b></p>)}</details>
      </>}
    </dialog>}
  </section>
}

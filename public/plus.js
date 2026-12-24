let sync={jobs:{},enabled:[]}
async function api(action,args={}){
 const data=await window.native.request({action,...args})
 if(action!=='ai')sync=data
 return data
}
async function initPlus(){
 try{await api('status');window.ready=true
 document.querySelector('strong').textContent=sync.demo?'Listing Desk · DEMO':'Listing Desk · LIVE'
 homePage();startDesktop()
 setInterval(async()=>{try{let before=JSON.stringify(sync.jobs);await api('status');notifySales(JSON.parse(before))
 if(browser.hidden&&before!==JSON.stringify(sync.jobs)&&!dirty&&!$('form')&&!$('publish'))homePage()
 else if($('health'))$('health').innerHTML=health()
 else if(before!==JSON.stringify(sync.jobs))toast('Order update — reopen inventory')
 }catch{toast('Monitor unreachable. Check connections.')}},20000)
 }catch(e){alert(e.message)}
}
function reconcile(x){
 let j=sync.jobs[x.id];if(!j)return
 x.live=[...x.live.filter(k=>!j.links[k]&&k!==j.sold),...Object.keys(j.links).filter(k=>['Live','Removing','Check removal'].includes(j.links[k].state))]
}
function health(){
 return (sync.demo?'Practice mode · Simulated orders only. ':'Live · Keep the app running. ')+ (!sync.demo&&!sync.enabled.length?'No automated stores enabled. Open Connections to set up browser or API access.':'Checks every 2 minutes.')+'<br>'+(sync.demo?[]:sync.enabled).map(k=>k+' · '+esc(sync.checks[k]?.error|| (sync.checks[k]?.time?new Date(sync.checks[k].time).toLocaleTimeString():'Waiting for listings'))).join(' &nbsp; ')
}
function dashboard(){
 let box=document.createElement('aside')
 box.innerHTML='<div id=health>'+health()+'</div><button id=poll>Check orders now</button>'
 $('app').prepend(box);removals(box)
 $('poll').onclick=async()=>{try{await api('poll');homePage()}catch(e){toast(e.message)}}
 for(let [id,j] of Object.entries(sync.jobs)){
 let x=items.find(x=>x.id==id)
 let msg=[j.conflict,!x?'Missing local item — restore backup':'',j.sold&&!x?.sale?'Sold on '+j.sold+' · Record actual price and costs':'',j.sold&&x?.live.length?'Check remaining listings':'',...Object.entries(j.links).filter(([k,l])=>l.error||l.state==='Check manually'||!sync.enabled.includes(k)).map(([k,l])=>k+' '+(l.error||'needs review'))].filter(Boolean).join(' · ')
 if(msg){let b=document.createElement('button');b.textContent=j.title+' — '+msg;b.onclick=()=>x&&desk(x);box.append(b)}
 }
}
function panel(x){
 let j=sync.jobs[x.id],targets=x.sites.filter(k=>sync.enabled.includes(k)&&!x.live.includes(k))
 let box=document.createElement('section');$('app').querySelector('nav').after(box)
 if(j){
 box.innerHTML='<h2>Order monitor</h2>'+Object.entries(j.links).map(([k,l])=>'<div class=market>'+k+' · '+esc(l.state)+' '+esc(l.id||l.offer)+' '+esc(l.error)+'</div>').join('')+'<p>'+esc(j.conflict|| (j.sold?'Sold on '+j.sold+' · Check any manual listings.':'Only connected listings above are monitored. Local edits do not update published details.'))+'</p>'
 browserJobs(box,x,j);if(sync.demo&&!j.sold)for(let k of Object.keys(j.links)){
 let b=document.createElement('button');b.textContent='Simulate sale on '+k;b.onclick=async()=>{await api('sale',{id:x.id,market:k});desk(x)};box.append(b)}
 return
 }
 if(x.sale||!targets.length){box.remove();return}
 box.innerHTML='<h2>'+ (sync.demo?'Practice publishing':'Publish once')+'</h2><p>'+targets.join(' · ')+' (one unit each). Verify results on every site. Unsupported forms need manual completion.</p>'+(!sync.demo? (targets.some(k=>['WooCommerce','eBay'].includes(k))?'<label>Public HTTPS photo URLs for eBay and WooCommerce, one per line<textarea id=urls></textarea></label>':'')+targets.filter(k=>assisted.includes(k)).map(k=>field('cat'+assisted.indexOf(k),k+' category')).join('')+(targets.includes('Poshmark')?field('original','Poshmark original price','','number'):'')+(targets.includes('eBay')?field('category','eBay category ID')+field('ebCondition','eBay condition code')+field('aspects','eBay specifics as JSON','{}'):'')+(targets.includes('Etsy')?field('taxonomy','Etsy taxonomy ID')+field('maker','Etsy who_made')+field('era','Etsy when_made'):''):'')+'<button class=primary id=publish>'+(sync.demo?'Simulate publish everywhere':'Publish to selected stores')+'</button>'
 $('publish').onclick=async e=>{
 let b=e.target;b.disabled=true
 try{
 const val=k=>$(k)?.value.trim()
 let p={categories:Object.fromEntries(assisted.map((k,i)=>[k,val('cat'+i)])),original:val('original'),urls:(val('urls')||'').split(/\s+/).filter(Boolean),condition:val('ebCondition'),category:val('category'),aspects:JSON.parse(val('aspects')||'{}'),taxonomy:val('taxonomy'),maker:val('maker'),era:val('era')}
 if(!sync.demo&&!confirm('Publish now on '+targets.join(', ')+' at '+money(x.price)+' each? Fees may apply. Detected sales will trigger automatic removal on the other connected sites.'))return
 b.textContent='Submitting… Keep open and verify each result.';await api('publish',{x,p,targets});if(b.isConnected)desk(x)
 }catch(e){alert(e.message)}finally{b.disabled=false;b.textContent=sync.demo?'Simulate publish everywhere':'Publish to selected stores'}
 }
}
async function record(x,market,done){
 if(sync.jobs[x.id]){
 if(sync.jobs[x.id].sold&&market!==sync.jobs[x.id].sold){alert('This item was already marked sold on '+sync.jobs[x.id].sold);return}
 if(!sync.demo&&!sync.jobs[x.id].sold&&!confirm('Confirm sale and remove remaining connected listings now?'))return
 try{await api('sale',{id:x.id,market});reconcile(x)}catch(e){alert(e.message);return}
 }
 done()
}
function addAI(){
 let b=document.createElement('button');b.type='button';b.textContent='Draft description · local AI'
 $('desc').parentNode.after(b)
 b.onclick=async()=>{
 let x=Object.fromEntries(['title','size','brand','condition','desc'].map(k=>[k,$(k).value]))
 b.disabled=true
 try{let {text}=await api('ai',{x});if(b.isConnected&&text&&confirm(text+'\n\nUse this draft? Verify details before publishing.')){$('desc').value=text;dirty=true}}
 catch{alert('Start Ollama locally with the model in settings (default llama3.2).')}finally{b.disabled=false}
 }
}

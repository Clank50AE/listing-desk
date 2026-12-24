
import fs from 'node:fs'

import {shops,browserClient,identity} from './browser.mjs'
import {channel} from './channels.mjs'

const read=f=>JSON.parse(fs.readFileSync(f)),cfg=read(fs.existsSync('settings.json')?'settings.json':'settings.example.json'),demo=cfg.mode!=='live',file=demo?'demo.json':'live.json',db=fs.existsSync(file)?read(file):{jobs:{},checks:{}},names={eBay:cfg.ebay,Etsy:cfg.etsy,WooCommerce:cfg.woo}
const enabled=Object.keys(names).filter(k=>demo||Object.values(names[k]).every(Boolean)&& (k!=='WooCommerce'||names[k].url.startsWith('https://')))
db.browserSites||={}
if(!demo)enabled.push(...Object.keys(db.browserSites).filter(k=>Object.hasOwn(shops,k)))
if(demo)enabled.push('Poshmark','Mercari','Facebook Marketplace','Depop','Vinted','Grailed','OfferUp','Craigslist')
const flush=()=>{fs.writeFileSync(file+'.tmp',JSON.stringify(db),{mode:0o600});fs.renameSync(file+'.tmp',file)}
const clients=Object.fromEntries(enabled.map(k=>[k,demo?null:shops[k]?browserClient(k,db.browserSites[k]):channel(k,names[k])]))
const must=(ok,msg)=>{if(!ok)throw Error(msg)}
function sold(j,k){
 if(j.sold&&j.sold!==k){j.conflict='Possible double sale on '+k+' — check orders now';return}
 j.sold=k;j.date||=new Date().toISOString().slice(0,10)
 for(let [n,l] of Object.entries(j.links))if(n===k)l.state='Sold';else if(l.state==='Live')l.state='Removing'
 flush()
}
async function poll(){
 for(let k of enabled){
 let jobs=Object.values(db.jobs).filter(j=>j.links[k]?.id&&['Live','Removing','Removed'].includes(j.links[k].state))
 if(!jobs.length||shops[k]&&!demo&&!jobs.some(j=>j.links[k].state==='Live'))continue
 let last=db.checks[k]||{},now=Date.now()
 try{
 let ids=demo?new Set():await clients[k].orders((last.time||Math.min(...jobs.map(j=>j.created)))-300000)
 for(let j of jobs)if(ids.has(String(j.links[k].id)))sold(j,k)
 db.checks[k]={time:now}
 }catch(e){db.checks[k]={...last,error:e.message}}
 flush()
 }
 await remove()
}
async function remove(){
 for(let j of Object.values(db.jobs))for(let [k,l] of Object.entries(j.links)){
 if(l.state!=='Removing'||!enabled.includes(k))continue
 try{if(!demo)await clients[k].remove(l);l.state='Removed';delete l.error}
 catch(e){l.error=e.message;if(shops[k])l.state='Check removal'}
 flush()
 }
}
async function run({action,x,p={},targets,id,market}){
 if(action==='ai'){
 let r=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:cfg.ollamaModel,stream:false,prompt:'Write a short resale description using ONLY these facts. No guesses, markdown or preamble. '+JSON.stringify(x)}),signal:AbortSignal.timeout(90000)})
 must(r.ok,'Check the local Ollama model');return {text:(await r.json()).response}
 }
 if(action==='browserConfig'&&!demo){
 must(Object.hasOwn(shops,market),'Unknown marketplace')
 let at=enabled.indexOf(market)
 if(p.url){
 clients[market]=browserClient(market,p.url)
 db.browserSites[market]=p.url
 if(at<0)enabled.push(market)
 }else{
 if(at>=0)enabled.splice(at,1)
 delete db.browserSites[market];delete clients[market]
 }
 delete db.checks[market];flush()
 }else if(action==='recover'&&!demo){
 let j=db.jobs[id],l=j?.links[market],c=shops[market]
 must(c&&l,'No such link')
 if(l.state==='Check removal'&&j.sold){
 l.state='Removed';delete l.error
 }else{
 must(!j.sold&&l.state==='Check manually','Review the item status')
 let key=identity(p.url,c)
 must(key&&!Object.values(db.jobs).some(y=>y.links[market]?.id===key),'Invalid or already linked listing ID')
 Object.assign(l,{id:key,url:p.url,state:'Live',title:j.title});delete l.error
 delete db.checks[market]
 }
 flush()
 }else if(action==='publish'){
 must(Number.isSafeInteger(x.id)&&!db.jobs[x.id]&&!x.sale&&x.price>0&&targets.length,'Already submitted or invalid item')
 must(targets.every(k=>enabled.includes(k)&&x.sites.includes(k)&&!x.live.includes(k)),'Check channels')
 if(!demo){
 if(targets.some(k=>shops[k]))must(x.photos.length&&x.photos.every(s=>s.startsWith('data:image/jpeg;base64,'))&&x.desc.trim(),'Add JPEG photos and a description')
 if(targets.some(k=>['WooCommerce','eBay'].includes(k)))must(p.urls.length&&p.urls.every(s=>/^https:\/\//.test(s)),'Provide public HTTPS photo links')
 if(targets.includes('eBay'))must(p.category&&p.condition&&x.title.length<=80,'Check eBay category, condition and title length')
 if(targets.includes('Etsy'))must(p.taxonomy&&p.maker&&p.era&&x.photos.length,'Check Etsy details and add a photo')
 }
 let j=db.jobs[x.id]={title:x.title,created:Date.now(),links:{}}
 for(let k of targets){
 let l=j.links[k]={state:'Submitting'};flush()
 try{
 l.id=demo?'demo-'+x.id:await clients[k].publish(x,p,l,flush)
 must(l.id,'Missing listing ID');if(!demo&&shops[k])must(!Object.values(db.jobs).some(y=>y!==j&&y.links[k]?.id===l.id),'Listing already linked');l.state='Live'
 }catch(e){if(shops[k])delete l.id;l.state='Check manually';l.error=e.message}
 flush()
 }
 await poll()
 }else if(action==='sale'){
 let j=db.jobs[id];must(j&&market&&(!j.sold||j.sold===market),'Check sale source')
 sold(j,market);await remove()
 }else if(action==='poll')await poll()
 else must(action==='status','Invalid action')
 return {demo,enabled,...db}
}
let queue=Promise.resolve()
function enqueue(fn){let next=queue.then(fn);queue=next.catch(console.error);return next}
export const request=input=>input.action==='ai'?run(input):enqueue(()=>run(input))
export const practice=demo
for(let j of Object.values(db.jobs))for(let l of Object.values(j.links))if(l.state==='Submitting')l.state='Check manually'
let polling=false;async function tick(){if(polling)return;polling=true;try{await enqueue(poll)}finally{polling=false}}
tick();setInterval(tick,120000)

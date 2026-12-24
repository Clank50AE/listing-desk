import electron from 'electron'
import {setTimeout as wait} from 'node:timers/promises'
const {WebContentsView}=electron
export const shops={
 Poshmark:{domain:'poshmark.com',create:'https://poshmark.com/create-listing',orders:'https://poshmark.com/order/sales',item:'^/listing/([^/]+)/?$',post:['list this item','list item','publish'],remove:['not for sale','mark as not for sale']},
 Mercari:{domain:'mercari.com',create:'https://www.mercari.com/sell/',orders:'https://www.mercari.com/mypage/selling/sold/',item:'^/(?:us/)?item/(m[0-9]+)/?$',post:['list','list item','publish'],remove:['deactivate','deactivate listing','deactivate item']},
 'Facebook Marketplace':{domain:'facebook.com',create:'https://www.facebook.com/marketplace/create/item',orders:'https://www.facebook.com/marketplace/you/selling',item:'^/marketplace/item/([0-9]+)/?$',post:['publish','post listing'],remove:['mark as sold','mark sold']}
}
function same(s,c){
 try{let u=new URL(s);return u.protocol==='https:'&&[c.domain,'www.'+c.domain].includes(u.hostname)&&!u.port&&!u.username&&!u.password}catch{return false}
}
export function identity(s,c){
 if(!same(s,c))return
 let slug=new URL(s).pathname.match(new RegExp(c.item))?.[1]
 return slug?.match(/-([a-f0-9]{24})$/i)?.[1]||slug
}
function inPage(c,op,a){
 const trim=s=>String(s||'').replace(/\s+/g,' ').trim(),norm=s=>trim(s).toLowerCase()
 const see=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'
 const query=(sel,r=document)=>Array.from(r.querySelectorAll(sel)).filter(see)
 const unique=els=>els.length===1?els[0]:null
 const label=e=>norm(e.getAttribute('aria-label')||e.innerText||e.value)
 const btn=(names,r=document)=>unique(query('button,[role=button],a,input[type=submit]',r).filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&names.includes(label(e))))
 const status=(names,r=document)=>query('span,div,p,strong,small,output,b,[role=status],td,h2,h3',r).some(e=>names.includes(norm(e.innerText)))
 const blocked=query('input[type=password],iframe[src*="captcha"],input[autocomplete=one-time-code]').length||/verify you are human|security check|confirm your identity/i.test(document.body.innerText.slice(0,1500))
 if(blocked)return {error:'Sign in or complete verification in Browser first.'}
 const itemURL=s=>{try{let u=new URL(s,location.href);return u.protocol==='https:'&&[c.domain,'www.'+c.domain].includes(u.hostname)&&u.pathname.match(new RegExp(c.item))?u.origin+u.pathname:null}catch{return null}}
 const heading=()=>query('h1,[role=heading],h2').some(e=>norm(e.innerText)===norm(a.title))
 const field=names=>unique(query('input:not([type=file]),textarea,select,[contenteditable=true],[role=combobox]').filter(e=>{
 if(e.disabled||e.readOnly)return false
 return [e.name,e.placeholder,e.getAttribute('aria-label'),e.getAttribute('data-testid'),e.labels?.[0]?.innerText,e.closest('label')?.querySelector('span')?.innerText,e.getAttribute('aria-labelledby')?.split(' ').map(id=>document.getElementById(id)?.innerText).join(' ')].some(v=>names.includes(norm(v).replace(/[＊*:]/g,'').replace(/[_-]/g,' ').replace(/\s*\(required\)$/,'').trim()))
 }))
 const val=e=>e.isContentEditable?e.innerText:e.value
 function write(e,v){
 if(e.isContentEditable)e.textContent=v
 else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,String(v))
 for(let k of ['input','change','blur'])e.dispatchEvent(new Event(k,{bubbles:true}))
 }
 if(op==='orders'){
 const found=[]
 let links=query('a[href]').filter(e=>itemURL(e.href))
 for(let link of links){
 let row=link.closest('tr,li,article,[role=row],[role=listitem],[data-testid*="order"],.order-card')
 if(!row)continue
 let urls=new Set(query('a[href]',row).map(e=>itemURL(e.href)).filter(Boolean))
 if(urls.size!==1||/cancel|refund|returned|unpaid|payment pending|awaiting payment/i.test(row.innerText))continue
 if(status(['paid','order paid','payment received','shipped','delivered','completed','order complete'],row))found.push(itemURL(link.href))
 }
 return {found,readable:links.length>0||status(['no sales yet','no orders yet','no orders'])}
 }
 if(op==='posted'){
 if(itemURL(location.href)&&heading())return {url:itemURL(location.href)}
 let link=unique(query('a[href]').filter(e=>['view listing','view your listing','view item'].includes(label(e))&&itemURL(e.href)))
 if(link&&status(['listing published','your listing is live','your listing has been published','item listed']))return {candidate:itemURL(link.href)}
 return {}
 }
 if(op==='remove'||op==='verify'){
 if(!itemURL(location.href)||!heading())return {}
 let scope=document.querySelector('main,[role=main]')||document
 if(status(c.domain==='facebook.com'?['sold','marked as sold']:c.domain==='poshmark.com'?['not for sale','this item is not for sale']:['inactive','deactivated','listing deactivated'],scope))return {done:true}
 if(op==='verify')return {}
 let b=btn(c.remove,scope),edit=btn(['edit listing','edit item'],scope)
 if(b){b.click();return {clicked:true}}
 if(edit&&c.domain!=='facebook.com'){edit.click();return {edit:true}}
 return {}
 }
 if(op==='edit'){
 let t=field(['title','listing title','item title'])
 if(!t||norm(val(t))!==norm(a.title))return {}
 if(c.domain==='poshmark.com'){
 let e=field(['availability','listing availability'])
 if(e?.tagName==='SELECT'){
 let option=Array.from(e.options).find(o=>norm(o.text)==='not for sale')
 if(!option)return {}
 if(e.value!==option.value){write(e,option.value);return {}}
 let b=btn(['update listing','save changes','save'])
 if(b){b.click();return {clicked:true}}
 }
 }
 let b=btn(c.remove)
 if(b){b.click();return {clicked:true}}
 return {}
 }
 if(op==='confirm'){
 let d=unique(query('dialog,[role=dialog],[aria-modal=true]'))
 let b=d&&btn(c.remove,d)
 if(b){b.click();return {clicked:true}}
 return {}
 }
 if(op==='next'){
 let b=btn(c.post)
 if(b&&norm(document.body.innerText).includes(norm(a.title))&&document.body.innerText.includes('$'+a.price)){b.click();return {clicked:true}}
 return {}
 }
 const aliases={title:['title','item title','listing title','what are you selling?','what are you selling today?'],price:['price','listing price','item price','selling price','price ($)'],desc:['description','item description','listing description','describe your item'],brand:['brand'],size:['size'],category:['category'],condition:['condition','item condition'],original:['original price']}
 if(op==='fill'){
 let t=field(aliases.title),p=field(aliases.price),desc=field(aliases.desc)
 if(!t||!p||!desc)return {}
 for(let k of Object.keys(aliases)){
 let e=field(aliases[k]),v=a[k]
 if(!e||!v)continue
 if(e.tagName==='SELECT'){
 let option=Array.from(e.options).find(o=>norm(o.text)===norm(v))
 if(!option)return {error:'Choose '+k+' on the site.'}
 write(e,option.value)
 }else if(e.isContentEditable||['INPUT','TEXTAREA'].includes(e.tagName)){
 if(trim(val(e))&&norm(val(e))!==norm(v)&&!(k==='price'&&Number(val(e))===Number(v)))return {error:'Existing '+k+' needs review.'}
 write(e,v)
 }
 }
 return {done:true}
 }
 if(op==='photos'){
 let input=unique(Array.from(document.querySelectorAll('input[type=file]')).filter(e=>!e.disabled&&(!e.accept||/image|jpg|jpeg/i.test(e.accept))))
 if(!input||input.files.length||(!input.multiple&&a.photos.length>1))return {error:'Photo picker needs review.'}
 let dt=new DataTransfer()
 a.photos.forEach((s,i)=>dt.items.add(new File([Uint8Array.from(atob(s.split(',')[1]),k=>k.charCodeAt(0))],i+'.jpg',{type:'image/jpeg'})))
 input.files=dt.files
 for(let k of ['input','change'])input.dispatchEvent(new Event(k,{bubbles:true}))
 return {done:true}
 }
 if(op==='submit'){
 let t=field(aliases.title),p=field(aliases.price),d=field(aliases.desc)
 if(!t||norm(val(t))!==norm(a.title)||!p||Number(String(val(p)).replace(/[$,]/g,''))!==a.price||!d||norm(val(d))!==norm(a.desc))return {}
 if(query(':invalid,[aria-invalid=true],[aria-busy=true],[role=progressbar]').length)return {}
 let b=btn(c.post),next=btn(['next','continue'])
 if(b){b.click();return {clicked:true}}
 if(next){next.click();return {next:true}}
 }
 return {}
}
async function task(c,url,fn){
 const view=new WebContentsView({webPreferences:{partition:'persist:shops',sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}})
 view.setBounds({x:0,y:0,width:1300,height:900})
 let wc=view.webContents
 wc.setWindowOpenHandler(()=>({action:'deny'}))
 for(let ev of ['will-redirect','will-navigate'])wc.on(ev,(e,u)=>{if(!same(u,c))e.preventDefault()})
 let timer=setTimeout(()=>{if(!wc.isDestroyed())wc.close()},65000)
 async function load(s){
 if(!same(s,c))throw Error('Unexpected marketplace address')
 await wc.loadURL(s);await wait(600)
 }
 async function check(op,a={},tries=1){
 for(let i=0;i<tries;i++){
 let s=wc.getURL()
 if(!same(s,c))throw Error('Session needs review')
 if(['fill','photos','submit','next'].includes(op)&&!new URL(s).pathname.startsWith(new URL(c.create).pathname.replace(/\/$/,'')))throw Error('Open the selling form and check sign-in.')
 if(['remove','verify'].includes(op)&&identity(s,c)!==identity(url,c))throw Error('Listing ID changed')
 if(op==='edit'&&!new URL(s).pathname.includes(identity(url,c)))throw Error('Cannot verify edit page ID')
 if(op==='orders'&&new URL(s).pathname.replace(/\/$/,'')!==new URL(url).pathname.replace(/\/$/,''))throw Error('Orders page redirected. Check sign-in and saved URL.')
 let data=await wc.executeJavaScriptInIsolatedWorld(1024,[{code:'('+inPage.toString()+')('+JSON.stringify(c)+','+JSON.stringify(op)+','+JSON.stringify(a)+')'}])
 if(data.error)throw Error(data.error)
 if(Object.keys(data).length)return data
 await wait(400)
 }
 return {}
 }
 try{await load(url);return await fn(check,load)}finally{clearTimeout(timer);if(!wc.isDestroyed())wc.close()}
}
export function browserClient(k,orders){
 let c=shops[k]
 if(!same(orders,c))throw Error('Invalid sales page')
 return {
 async publish(x,p,l,flush){
 let a={title:x.title,price:x.price,desc:[x.desc,x.brand,x.size,x.condition].filter(Boolean).join('\n'),size:x.size,brand:x.brand,condition:x.condition,category:p.categories?.[k],original:p.original}
 l.title=x.title
 return task(c,c.create,async(check,load)=>{
 if(!(await check('fill',a,12)).done)throw Error('Cannot identify listing fields. Check sign-in or complete manually.')
 await check('photos',{photos:x.photos})
 await wait(1600)
 l.attempted=true;flush()
 let result=await check('submit',a,14)
 if(!result.clicked&&!result.next){l.attempted=false;throw Error('Form incomplete. Check required fields, photos or shipping.')}
 if(result.next){await wait(650);if(!(await check('next',a,8)).clicked)throw Error('Review second page before continuing.')}
 await wait(850)
 let r=await check('posted',a,20)
 if(r.candidate){await load(r.candidate);r=await check('posted',a,8)}
 let id=identity(r.url,c)
 if(!id)throw Error('Submission unverified. Check inventory before trying again.')
 l.url=r.url;return id
 })
 },
 async orders(){
 return task(c,orders,async check=>{
 await wait(900);const r=await check('orders')
 if(!r.readable)throw Error('Could not verify visible order rows. Check sales manually.')
 return new Set(r.found.map(s=>identity(s,c)).filter(Boolean))
 })
 },
 async remove(l){
 if(!l.id||l.id!==identity(l.url,c))throw Error('Missing verified listing URL')
 return task(c,l.url,async(check,load)=>{
 let a={title:l.title},r=await check('remove',a,10)
 if(r.done)return
 if(r.edit){await wait(850);r=await check('edit',a,10)}
 if(!r.clicked)throw Error('No unique availability control. Remove manually.')
 await wait(750);await check('confirm',a)
 await wait(850);await load(l.url)
 if(!(await check('verify',a,8)).done)throw Error('Removal unverified. Check the site.')
 })
 }
 }
}

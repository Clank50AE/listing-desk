import fs from 'node:fs'
const json={'Content-Type':'application/json'},form={'Content-Type':'application/x-www-form-urlencoded'},basic=(a,b)=>'Basic '+Buffer.from(a+':'+b).toString('base64')
async function call(url,method='GET',headers={},body){
 const r=await fetch(url,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(25000)})
 let data=await r.text(),v
 try{v=JSON.parse(data)}catch{}
 if(!r.ok)throw Error('HTTP '+r.status+' '+String(v?.errors?.[0]?.longMessage||v?.message||v?.error_description||v?.error||'Check account permissions and listing fields').slice(0,240))
 if(data&&!v)throw Error('Unexpected API response')
 return v
}
const cache={}
export function channel(name,c){
 let ebay=name==='eBay',etsy=name==='Etsy',base=ebay?'https://api.ebay.com/sell/':etsy?'https://api.etsy.com/v3/application/':c.url.replace(/\/$/,'')+'/wp-json/wc/v3/'
 async function auth(){
 if(!etsy&&!ebay)return {Authorization:basic(c.key,c.secret)}
 if(!cache[name]||Date.now()>cache[name].until){
 const path='etsy-token.json',refresh=etsy&&fs.existsSync(path)?JSON.parse(fs.readFileSync(path)).refresh_token:c.refreshToken
 let r=await call(ebay?'https://api.ebay.com/identity/v1/oauth2/token':'https://api.etsy.com/v3/public/oauth/token','POST',{...form,...ebay?{Authorization:basic(c.clientId,c.secret)}:{}},new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh,...etsy?{client_id:c.key}:{}}))
 if(!r.access_token)throw Error('Reconnect '+name)
 if(etsy&&r.refresh_token){fs.writeFileSync(path+'.tmp',JSON.stringify({refresh_token:r.refresh_token}),{mode:0o600});fs.renameSync(path+'.tmp',path)}
 cache[name]={token:r.access_token,until:Date.now()+(r.expires_in-120)*1000}
 }
 return {Authorization:'Bearer '+cache[name].token,...etsy?{'x-api-key':c.key+':'+c.secret}:{'Content-Language':'en-US'}}
 }
 async function api(path,method='GET',data){
 let multi=data instanceof FormData
 return call(base+path,method,{...await auth(),...multi?{}:etsy?form:json},multi?data:data?etsy?new URLSearchParams(data):JSON.stringify(data):undefined)
 }
 const shop='shops/'+c.shop+'/',inv='inventory/v1/'
 return {
 async publish(x,p,link,flush){
 const sku='LD-'+x.id,description=[x.desc,x.brand,x.size,x.condition].filter(Boolean).join('\n'),price=x.price.toFixed(2)
 if(ebay){
 await api(inv+'inventory_item/'+sku,'PUT',{availability:{shipToLocationAvailability:{quantity:1}},condition:p.condition,product:{title:x.title,description,imageUrls:p.urls,aspects:p.aspects}})
 const {paymentPolicyId,returnPolicyId,fulfillmentPolicyId}=c
 link.offer=(await api(inv+'offer','POST',{sku,marketplaceId:'EBAY_US',format:'FIXED_PRICE',availableQuantity:1,categoryId:p.category,listingDescription:description,listingDuration:'GTC',merchantLocationKey:c.location,listingPolicies:{paymentPolicyId,returnPolicyId,fulfillmentPolicyId},pricingSummary:{price:{value:price,currency:'USD'}}})).offerId
 if(!link.offer)throw Error('Missing offer ID')
 flush()
 return (await api(inv+'offer/'+link.offer+'/publish','POST')).listingId
 }
 if(etsy){
 let id=(await api(shop+'listings','POST',{quantity:1,title:x.title,description,price,who_made:p.maker,when_made:p.era,taxonomy_id:p.taxonomy,shipping_profile_id:c.shipping_profile_id,readiness_state_id:c.readiness_state_id})).listing_id
 if(!id)throw Error('Missing draft ID')
 link.id=id;flush()
 for(const [i,img] of x.photos.entries()){
 let f=new FormData();f.append('image',new Blob([Buffer.from(img.split(',')[1],'base64')],{type:'image/jpeg'}),'item.jpg');f.append('rank',String(i+1))
 await api(shop+'listings/'+id+'/images','POST',f)
 }
 await api(shop+'listings/'+id,'PATCH',{state:'active'})
 return id
 }
 return (await api('products','POST',{name:x.title,type:'simple',status:'publish',sku,regular_price:price,description,manage_stock:true,stock_quantity:1,backorders:'no',sold_individually:true,images:p.urls.map(src=>({src}))})).id
 },
 async remove(l){
 if(ebay)return api(inv+'offer/'+l.offer+'/withdraw','POST')
 if(etsy)return api(shop+'listings/'+l.id,'PATCH',{state:'inactive'})
 return api('products/'+l.id,'PUT',{status:'draft',stock_quantity:0})
 },
 async orders(since){
 let ids=new Set(),iso=new Date(since).toISOString()
 for(let i=0;i<100;i++){
 let r=await api(ebay?'fulfillment/v1/order?limit=100&offset='+i*100+'&filter='+encodeURIComponent('lastmodifieddate:['+iso+'..]'):etsy?shop+'receipts?limit=100&offset='+i*100+'&min_last_modified='+Math.floor(since/1000):'orders?per_page=100&page='+(i+1)+'&modified_after='+encodeURIComponent(iso))
 let rows=ebay?r.orders||[]:etsy?r.results:r
 for(let o of rows){
 if(ebay&&o.orderPaymentStatus==='PAID'&&(!o.cancelStatus||o.cancelStatus.cancelState==='NONE_REQUESTED'))for(let t of o.lineItems)ids.add(String(t.legacyItemId))
 if(etsy&&o.is_paid&&!o.is_canceled)for(let t of o.transactions)ids.add(String(t.listing_id))
 if(!etsy&&!ebay&&['completed','processing'].includes(o.status))for(let t of o.line_items)ids.add(String(t.product_id))
 }
 if(rows.length<100)return ids
 }
 throw Error('Order volume exceeds polling limit')
 }
 }
}

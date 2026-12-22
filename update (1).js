const admin=require('firebase-admin');
admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_KEY))});
const db=admin.firestore();
const AR={'Real Madrid':'ريال مدريد','Barcelona':'برشلونة','Atlético':'أتلتيكو مدريد','Athletic':'أتلتيك بلباو','Sociedad':'ريال سوسيداد','Betis':'ريال بيتيس','Villarreal':'فياريال','Valencia':'فالنسيا','Sevilla':'إشبيلية','Celta':'سيلتا فيغو','Osasuna':'أوساسونا','Getafe':'خيتافي','Rayo':'رايو فاليكانو','Alavés':'ألافيس','Espanyol':'إسبانيول','Mallorca':'ريال مايوركا','Girona':'جيرونا','Levante':'ليفانتي','Elche':'إلتشي','Oviedo':'ريال أوفييدو','Santander':'راسينغ سانتاندير','Deportivo La':'ديبورتيفو لاكورونيا','Málaga':'مالقة'};
const ar=t=>AR[Object.keys(AR).find(k=>t.name.includes(k))]||t.shortName;
const VOID=['POSTPONED','CANCELLED','SUSPENDED'];

async function createRound(api,lastN){
 const year=+api[0].season.startDate.slice(0,4),days={};
 for(const m of api)if(['SCHEDULED','TIMED'].includes(m.status)&&Date.parse(m.utcDate)>Date.now())(days[m.matchday]??=[]).push(m);
 const md=Object.keys(days).map(Number).sort((a,b)=>a-b).find(d=>days[d].length>=7&&year*100+d>lastN);
 if(!md)return;
 const matches=days[md].sort((a,b)=>a.utcDate.localeCompare(b.utcDate)).slice(0,7).map(m=>({id:m.id,h:ar(m.homeTeam),a:ar(m.awayTeam),hl:m.homeTeam.crest,al:m.awayTeam.crest,t:Date.parse(m.utcDate)}));
 const n=year*100+md;
 await db.doc('rounds/'+n).create({n,matches,h:Array(7).fill(null),a:Array(7).fill(null),done:false,close:new Date(matches[0].t)});
}
const score=(e,h,a)=>h.reduce((s,x,i)=>x==null?s:s+(e.h[i]===x&&e.a[i]===a[i]?3:Math.sign(e.h[i]-e.a[i])===Math.sign(x-a[i])?1:0),0);

async function finish(ref,h,a){
 await db.runTransaction(async tx=>{
  const r=(await tx.get(ref)).data();if(r.done)return;
  const best={};(await tx.get(db.collection('entries').where('round','==',r.n))).forEach(d=>{const e=d.data();best[e.uid]=Math.max(best[e.uid]||0,score(e,h,a))});
  const top=Math.max(0,...Object.values(best));
  const win=top?Object.keys(best).filter(u=>best[u]===top):[];
  const docs=win.length?await tx.getAll(...win.map(u=>db.doc('users/'+u))):[];
  docs.forEach(d=>tx.update(d.ref,{coins:admin.firestore.FieldValue.increment(10)}));
  tx.update(ref,{h,a,done:true,winners:docs.map(d=>d.data().name)});
 });
}
(async()=>{
 const res=await fetch('https://api.football-data.org/v4/competitions/PD/matches',{headers:{'X-Auth-Token':process.env.FOOTBALL_KEY}});
 if(!res.ok)throw new Error('API '+res.status);
 const api=(await res.json()).matches;
 const snap=(await db.collection('rounds').orderBy('n','desc').limit(1).get()).docs[0];
 const r=snap?.data();
 if(!r||r.done)return createRound(api,r?.n||0);
 const now=r.matches.map(m=>api.find(x=>x.id===m.id));
 if(Date.now()<r.close.toMillis()){
  const matches=r.matches.map((m,i)=>({...m,t:now[i]&&!VOID.includes(now[i].status)?Date.parse(now[i].utcDate):m.t}));
  return snap.ref.update({matches,close:new Date(Math.min(...matches.map(m=>m.t)))});
 }
 const h=[],a=[];let over=true;
 now.forEach((m,i)=>{const fin=m&&['FINISHED','AWARDED'].includes(m.status);
  h[i]=fin?m.score.fullTime.home:null;a[i]=fin?m.score.fullTime.away:null;
  // المؤجلة أو المنقولة لأكثر من 5 أيام لا تُحتسب
  if(!fin&&m&&!VOID.includes(m.status)&&Date.parse(m.utcDate)-r.close.toMillis()<5*864e5)over=false;});
 if(over)await finish(snap.ref,h,a);else await snap.ref.update({h,a});
})().catch(e=>{console.error(e);process.exit(1)});

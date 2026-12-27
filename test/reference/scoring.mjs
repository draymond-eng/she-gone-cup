// Reference logic only; production website still needs persistent data and authorized edits.
export function calculateMatchStrokes(players, course, allowance=1) {
  const ch = players.map(p => ({id:p.id,ch:p.handicapIndex*course.slope/113+course.rating-course.par}));
  const low = Math.min(...ch.map(p=>p.ch));
  return Object.fromEntries(ch.map(p=>[p.id,Math.round((p.ch-low)*allowance+1e-10)]));
}
export function strokesOnHole(handicap,si) {
  if (!Number.isInteger(handicap)||handicap<0||!Number.isInteger(si)||si<1||si>18) throw Error("Invalid handicap or stroke index");
  return Math.floor(handicap/18)+(si<=handicap%18?1:0);
}
export function scoreHole(hole, round, gross={}) {
  const ids=[...round.teamA,...round.teamB];
  if (ids.some(id=>gross[id]!=null&&(!Number.isInteger(gross[id])||gross[id]<1))) throw Error("Gross score must be a positive integer");
  if(ids.some(id=>gross[id]==null)) return null;
  const net=Object.fromEntries(ids.map(id=>[id,gross[id]-strokesOnHole(round.matchStrokes[id],hole.strokeIndex)]));
  const bestA=Math.min(...round.teamA.map(id=>net[id]));
  const bestB=Math.min(...round.teamB.map(id=>net[id]));
  return {net,bestA,bestB,winner:bestA<bestB?'A':bestA>bestB?'B':'tie'};
}
const delta=r=>r.winner==='A'?1:r.winner==='B'?-1:0;
export function roundScore(course,round,scores={}) {
  const holes=course.holes.map(h=>scoreHole(h,round,scores[h.number]));
  let margin=0, through=0, official=null;
  for(let i=0;i<18;i++) {
    if(!holes[i]) break;
    through=i+1; margin+=delta(holes[i]);
    if(!official && Math.abs(margin)>18-through) {
      const remaining=18-through;
      official={winner:margin>0?'A':'B',result:remaining===0?String(Math.abs(margin))+' UP':Math.abs(margin)+' & '+remaining,clinchedAt:through};
    }
  }
  const complete=holes.every(Boolean);
  if(complete && !official) official={winner:'tie',result:'AS',clinchedAt:18};
  const ids=[...round.teamA,...round.teamB];
  const gross=complete?Object.fromEntries(ids.map(id=>[id,course.holes.reduce((sum,h)=>sum+scores[h.number][id],0)])):null;
  const net=complete?Object.fromEntries(ids.map(id=>[id,holes.reduce((sum,h)=>sum+h.net[id],0)])):null;
  const differential=complete?holes.reduce((sum,h)=>sum+delta(h),0):null;
  const points=complete?Object.fromEntries(ids.map(id=>[id,official.winner==='tie'?0.5:(round['team'+official.winner].includes(id)?1:0)])):null;
  return {holes,through,margin,official,complete,gross,net,differential,points};
}
// Only pass finalized, complete results. Exact ties are retained, not resolved by display order.
export function standings(players, rounds) {
  const rows=players.map(p=>{
    let points=0,differential=0,net=0,completedRounds=0;
    const byRound={};
    for(const {round,result} of rounds) {
      if(!result.complete)continue;
      if(!Object.hasOwn(result.points,p.id))continue;
      completedRounds++;
      byRound[round.id]=result.points[p.id];
      points+=result.points[p.id];
      differential+=round.teamA.includes(p.id)?result.differential:-result.differential;
      net+=result.net[p.id];
    }
    return {id:p.id,name:p.name,points,differential,net,completedRounds,byRound};
  });
  rows.sort((a,b)=>b.points-a.points||b.differential-a.differential||a.net-b.net);
  rows.forEach((r,i)=>{const prev=rows[i-1];r.rank=prev&&prev.points===r.points&&prev.differential===r.differential&&prev.net===r.net?prev.rank:i+1;});
  return rows;
}

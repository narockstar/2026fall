// Reminder schedule shared by the page and the server (the server loads this file with node:vm).
// 시작하자마자 items: D-7·D-3·D-1 09:00 before the opening, then 1h·10min before and at the opening.
// Others: an "opens today" note at the start time, plus D-7·D-3·D-1 at 09:00; timed deadlines 3h and 1h before; all-day ones at 09:00·15:00·21:00 that day
// (hourly until midnight if added after 21:00); after the deadline every 3h until done. Points before the item was added are skipped.
var Sched=(function(){
  const pd=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d);};
  const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x;};
  const dueAt=t=>{const d=pd(t.date);if(t.time){const [h,m]=t.time.split(':').map(Number);d.setHours(h,m,0,0);}else d.setHours(23,59,0,0);return d;};
  const startAt=t=>{if(!t.start||!t.start.date)return null;const d=pd(t.start.date);if(t.start.time){const [h,m]=t.start.time.split(':').map(Number);d.setHours(h,m,0,0);}else d.setHours(9,0,0,0);return d;};
  // 시작하자마자(rush) items count down to the opening until it passes, then to the deadline
  const focusAt=t=>{const st=startAt(t);return t.rush&&st&&st>Date.now()?st:dueAt(t);};
  const hourL=h=>`${h<12?'오전':'오후'} ${h>12?h-12:h}시`;
  function schedule(t){const due=dueAt(t),st=startAt(t),rush=!!(t.rush&&st),pts=[];
    const anchor=rush?t.start.date:t.date;
    [7,3,1].forEach(n=>{const x=addDays(pd(anchor),-n);x.setHours(9,0,0,0);pts.push({at:x,l:`${rush?'시작 ':''}D-${n} 오전 9시`});});
    if(rush)[[60,'시작 1시간 전'],[10,'시작 10분 전'],[0,'지금 시작해요']].forEach(([m,l])=>pts.push({at:new Date(+st-m*6e4),l}));
    else if(st)pts.push({at:st,l:'오늘부터 신청할 수 있어요'});
    if(t.time){[3,1].forEach(h=>pts.push({at:new Date(due-h*36e5),l:`마감 ${h}시간 전`}));pts.push({at:new Date(due-10*6e4),l:'마감 10분 전'},{at:due,l:'지금 마감이에요'});}
    else{[9,15,21].forEach(h=>{const x=pd(t.date);x.setHours(h,0,0,0);pts.push({at:x,l:`당일 ${hourL(h)}`});});
      const c=t.created&&new Date(t.created),last=pd(t.date);last.setHours(21,0,0,0);
      if(c&&ymd(c)===t.date&&c>=last)for(let at=new Date(t.created+36e5);ymd(at)===t.date;at=new Date(+at+36e5))pts.push({at,l:'1시간마다 (자정 전까지)'});}
    for(let i=1;i<=8;i++)pts.push({at:new Date(+due+i*3*36e5),l:'마감 후 3시간마다'});
    const seen=new Set();
    return pts.filter(p=>!(t.created&&p.at<t.created)&&!seen.has(+p.at)&&seen.add(+p.at)).sort((a,b)=>a.at-b.at);}
  const round=t=>Math.max(1,schedule(t).filter(p=>p.at<=Date.now()).length);
  const nextAlarm=t=>{if(t.snooze>Date.now())return {at:new Date(t.snooze),l:'1시간 뒤 다시'};return schedule(t).find(p=>p.at>Date.now());};
  return {dueAt,startAt,focusAt,schedule,round,nextAlarm};
})();

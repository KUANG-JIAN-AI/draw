import { createAdaptiveFilter } from "../static/js/drawing-tools.js";
import { estimate, palmPixels } from "../static/js/range-meter.js";
import { accumulator } from "../static/js/experiment-data.js";
import { writeFileSync } from "node:fs";
import { cpus, platform, arch } from "node:os";

const save = (name, content) => writeFileSync(new URL(name, import.meta.url),content);
const mean = a => a.reduce((n,x)=>n+x,0)/a.length;
const sd = a => Math.sqrt(a.reduce((s,x)=>s+(x-mean(a))**2,0)/(a.length-1));
const rms = a => Math.sqrt(mean(a.map(x=>x*x)));
const modes = ["off","medium","strong","adaptive"];
function filter(mode) {
  const f=createAdaptiveFilter();
  const k=1-(1-({off:1,medium:.55,strong:.3}[mode] ?? 1))**(1000/30/33.33);
  let last;
  return (p,i) => {
    if (mode==="adaptive") return f.update(p,i*1000/30,1);
    if (!last) last=p;
    return last={x:last.x+k*(p.x-last.x), y:last.y+k*(p.y-last.y)};
  };
}
const rows=["seed,filter,static_motion_rms_px,static_error_rms_px,moving_error_rms_px"];
const summary=["filter,metric,mean,sd,n"];
const values=[];
for(let seed=1;seed<=30;seed++){
  let state=seed;
  const noise=()=>((state=(1664525*state+1013904223)>>>0)/4294967296-.5)*8;
  const samples=Array.from({length:600},(_,i)=>{
    const a=Math.max(0,i-300)*2*Math.PI/120;
    const x=600+150*Math.sin(a), y=450+80*Math.sin(2*a);
    return {x,y,p:{x:x+noise(),y:y+noise()}};
  });
  for(const mode of modes){
    const apply=filter(mode);
    const out=samples.map(({p},i)=>apply(p,i));
    const err=out.map((p,i)=>Math.hypot(p.x-samples[i].x,p.y-samples[i].y));
    const metrics=[rms(out.slice(31,300).map((p,i)=>Math.hypot(p.x-out[i+30].x,p.y-out[i+30].y))),
       rms(err.slice(30,300)),rms(err.slice(300))];
    values.push({mode,metrics});
    rows.push([seed,mode,...metrics].join(","));
  }
}
for(const mode of modes) for(const [i,name] of ["static_motion_rms_px","static_error_rms_px","moving_error_rms_px"].entries()){
  const a=values.filter(x=>x.mode===mode).map(x=>x.metrics[i]);
  summary.push([mode,name,mean(a),sd(a),a.length].join(","));
}
save("filter_trials.csv",rows.join("\n")+"\n");
save("filter_summary.csv",summary.join("\n")+"\n");
const raw=["component,batch,iterations,elapsed_ms,us_per_iteration"];
const timings={};
let checksum=0;
const hand={0:{x:.5,y:.75},9:{x:.5,y:.5}};
const points=Array.from({length:1000},(_,i)=>({x:500+Math.sin(i*.1)*100,y:300+i%30}));
for(const name of ["adaptive","range_and_stats"]){
  const durations=[];
  const n=100000;
  for(let batch=-5;batch<30;batch++){
    const f=filter("adaptive"), a=accumulator();
    const start=performance.now();
    if(name==="adaptive"){
      for(let i=0;i<n;i++)checksum+=f(points[i%1000],i).x;
    }else{
      for(let i=0;i<n;i++){
        hand[9].y=points[i%1000].y/720;
        const r=estimate({cm:40,pixels:180},palmPixels(hand,1280,720));
        a.add({time:i*33,ms:15,detected:true,cm:r.cm,actual:40,x:i,y:5});
      }
      checksum+=a.read().rmse;
    }
    const elapsed=performance.now()-start;
    if(batch>=0){
      durations.push(elapsed*1000/n);
      raw.push([name,batch+1,n,elapsed,elapsed*1000/n].join(","));
    }
  }
  durations.sort((a,b)=>a-b);
  timings[name]={median_us:(durations[14]+durations[15])/2,p95_us:durations[28]};
}
save("timings.csv",raw.join("\n")+"\n");
save("environment.json", JSON.stringify({date:new Date().toISOString(),node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,timings,checksum},null,2)+"\n");

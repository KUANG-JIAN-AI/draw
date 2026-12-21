import test from "node:test";
import assert from "node:assert/strict";
import { accepted, plan, slot, studyReport, trialCSV, summarize, jitter } from "../static/js/study.js";

test("three repeats, nine distances and four pose conditions",()=>{
  assert.equal(plan.length,39);
  assert.equal(new Set(plan.map(slot)).size,39);
  for (const rep of [1,2,3]) {
    assert.equal(plan.filter(x=>x.rep===rep && x.kind==="distance").length,9);
    assert.equal(plan.filter(x=>x.rep===rep && x.kind==="pose").length,4);
  }
});

test("incomplete, missing, and multiple hands are never counted as zero distance error",()=>{
  const points = [
    {time:0,actual:"40",cm:36,x:5,y:6,pose:"open",ms:2},
    {time:30,actual:"40",cm:40,x:null,pose:"multiple",ms:10},
    {time:70,actual:"40",x:null,pose:"none",ms:5},
  ];
  const s = summarize(points,"open");
  assert.equal(s.valid,1);
  assert.equal(s.mae,4);
  assert.equal(s.rmse,4);
  assert.equal(s.p95,10);
  assert.equal(s.match,100/3);
  assert.deepEqual(s.jitter,[null,null,null,null]);
  const run={id:"r",date:0,complete:true,actual:40,study:{...plan[2],batch:"P01",...s,finished:true},stats:{seconds:29.9,rate:66.67,n:3,fps:25}};
  assert.ok(accepted(run));
  assert.equal(accepted({...run,complete:false}),false);
  assert.equal(accepted({...run,stats:{seconds:12}}),false);
  assert.match(studyReport([run],k=>k),/1 \/ 39/);
  const csv = trialCSV([run]).split("\r\n");
  assert.equal(csv[0].split(",").length,csv[1].split(",").length);
});

test("paired motion RMS breaks on a tracking dropout",()=>{
  const inputs = [0,1,2,3].map(i=>({x:i*3,y:i*4,time:i*30}));
  inputs.push({time:500,x:1000,y:1200});
  const metrics = jitter(inputs);
  assert.equal(metrics[0],5);
  assert.ok(metrics.slice(1).every(x=>x<5));
});

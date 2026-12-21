import { expect, it } from "vitest";
import { aggregate, type Signal } from "@/lib/potter/engine";
import { activeEtfSignals, etfAboutToActivate, ETF_TFS, etfDayMove, leadingEtfs, scanEtf, type EtfResult } from "@/lib/potter/etfs";
it("reads exactly the nine ETF timeframes", () => {
 expect(ETF_TFS).toEqual(["15m", "30m", "45m", "1H", "2H", "4H", "8H", "12H", "24H"]);
 const five = [{ t: 0, o: 100, h: 101, l: 99, c: 100 }];
 expect(scanEtf("SPY", [], five, 0, "Range").byTf.map(a=>a.tf)).toEqual(ETF_TFS);
 expect(scanEtf("SPY", [], [], 0, "Range").byTf.map(a=>a.tf)).toEqual(["1H", "2H", "4H", "8H", "12H", "24H"]);
});
it("cuts 45-minute candles on Eastern clock boundaries", () => {
 const t = Date.UTC(2026,11,21,14,0)/1000;
 const bars = Array.from({length:9},(_,i)=>({t:t+i*300,o:100,h:102,l:99,c:101}));
 expect(aggregate(bars,"45m")).toHaveLength(1);
 expect(aggregate(bars,"45m")[0]?.end).toBe(t+2700);
});
it("day strength uses regular-session open and newest regular price, not after-hours", () => {
 const t=Date.UTC(2026,11,21,14,30)/1000;
 expect(etfDayMove([{t,o:100,h:102,l:99,c:101},{t:t+3600,o:101,h:104,l:100,c:103},{t:t+8*3600,o:103,h:150,l:103,c:149}])).toBeCloseTo(3);
});
const row=(ticker:string,status:Signal["status"],dayMove:number,dir:Signal["dir"]="Long"):EtfResult=>({summary:{ticker,state:"",position:"",nearest:"",price:100,top:null,cb:null,floor:null},signals:[{ticker,status,dir,tf:"1H",live:100,trigger:100,flags:[],sameBoxOn:[],topTouches:2,floorTouches:2,quality:"CLEAN",rr1:null} as unknown as Signal],byTf:[],dayMove});
it("confirmed setups lead waiting ones, then directional day strength leads",()=>{
 expect(leadingEtfs([row("SPY","WATCH",5),row("QQQ","TRIGGERED",1),row("IWM","TRIGGERED",-3,"Short")]).map(x=>x.ticker)).toEqual(["IWM","QQQ","SPY"]);
});

it("shows only actual ETF setup timeframes and flashes only Ready", () => {
 const result = row("SPY", "READY", 1);
 expect(activeEtfSignals(result).map(s => s.tf)).toEqual(["1H"]);
 expect(activeEtfSignals()).toEqual([]);
 expect(etfAboutToActivate({status:"READY"})).toBe(true);
 expect(etfAboutToActivate({status:"WATCH"})).toBe(false);
 expect(etfAboutToActivate({status:"TRIGGERED"})).toBe(false);
});

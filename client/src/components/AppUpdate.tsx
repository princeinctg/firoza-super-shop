"use client";
import {useEffect,useState} from "react";
const customer="customer";
function cmp(a:string,b:string){const x=a.split(".").map(Number),y=b.split(".").map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)-(y[i]||0)}return 0}
export default function AppUpdate(){const[info,setInfo]=useState<any>(null);const[hide,setHide]=useState(false);const[msg,setMsg]=useState("Ek tap-e update korun");
useEffect(()=>{const n=(window as any).FirozaNative;if(!n?.getAppVersion)return;const cur=n.getAppVersion();
fetch("https://firoza-api-backup.vercel.app/api/app-version").then(r=>r.json()).then(j=>{const d=j.data?.[customer];if(d&&cmp(d.version,cur)>0)setInfo({...d,cur})}).catch(()=>{})},[]);
if(!info||hide)return null;
return <div style={{position:"fixed",left:12,right:12,bottom:76,zIndex:9999,background:"#6d28d9",color:"#fff",borderRadius:16,padding:14,boxShadow:"0 10px 30px rgba(0,0,0,.3)",display:"flex",gap:10,alignItems:"center"}}>
<div style={{flex:1}}><b>Notun update ache v{info.version}</b><div style={{fontSize:13,opacity:.9}}>{msg}</div></div>
<button onClick={()=>{setMsg("Download hocche... notification e tap kore Install korun");const n=(window as any).FirozaNative;if(n?.downloadUpdate){n.downloadUpdate(info.url);return}const u=new URL(info.url);location.href="intent://"+u.host+u.pathname+"#Intent;scheme=https;action=android.intent.action.VIEW;end"}} style={{background:"#fff",color:"#6d28d9",fontWeight:900,borderRadius:999,padding:"10px 18px"}}>Update</button>
<button onClick={()=>setHide(true)} aria-label="Close" style={{color:"#fff",fontWeight:900}}>✕</button></div>}

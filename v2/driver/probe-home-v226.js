// probe: sup home render with long wait (v2.26 audit — verify dark/01 empty shot)
const fs=require('fs');const path=require('path');
const {app,BrowserWindow}=require('electron');
const BASE=process.env.SRV||'http://127.0.0.1:3323';
const OUT=path.join(__dirname,'probe-home-v226');
fs.mkdirSync(OUT,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let win,errs=[];
async function shot(name){
  for(let i=0;i<3;i++){
    await new Promise(r=>win.webContents.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))"));
    await sleep(600);
    const img=await win.webContents.capturePage();
    const png=img.toPNG();
    if(png.length>30000){fs.writeFileSync(path.join(OUT,name),png);console.log('SHOT',name,png.length,'bytes');return;}
  }
  console.log('SHOT-WARN',name,'small');
}
app.whenReady().then(async()=>{
  win=new BrowserWindow({width:1914,height:1020,show:false,webPreferences:{nodeIntegration:false,contextIsolation:true}});
  win.webContents.on('console-message',e=>{if(e.level==='error')errs.push(e.message);});
  await win.loadURL(BASE+'/');
  await sleep(2500);
  await win.webContents.executeJavaScript("localStorage.setItem('kbServerUrl','"+BASE+"');location.reload();");
  await sleep(2500);
  await win.webContents.executeJavaScript("store.setTheme('dark')");
  await sleep(500);
  await win.webContents.executeJavaScript("requireAdmin('ورود تستی', function(){}, 'sup')");
  await sleep(600);
  await win.webContents.executeJavaScript("document.querySelector('#adminUser').value='supervisor';document.querySelector('#adminPw').value='1234';document.querySelector('#adminOk').click();");
  await sleep(3000);
  const st=await win.webContents.executeJavaScript("JSON.stringify({view:document.querySelector('#view-home')?document.querySelector('#view-home').style.display:'?',live:document.querySelector('#liveBox')?document.querySelector('#liveBox').children.length:-1,homeTxt:(document.querySelector('#view-home')||{textContent:''}).textContent.length})");
  console.log('HOME-STATE',st);
  await win.webContents.executeJavaScript("showView('home')");
  await sleep(2500);
  await shot('home-dark-reprobe.png');
  console.log('ERRORS',JSON.stringify(errs));
  app.quit();
});

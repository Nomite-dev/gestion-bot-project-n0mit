/** V2-97 - vue Passation : diagnostic serveur et export texte, sans secret. */
export const SERVER_HANDOVER_PANEL_JS = String.raw`
S.ho=null;S.hoGuilds=null;S.hoError='';S.hoBusy=false;S.hoSel='';S.hoMsg='';
function hoEscape(v){return esc(v==null?'':String(v))}
function hoGuildList(){return (S.hoGuilds&&S.hoGuilds.guilds)||[]}
function hoPick(){var g=hoGuildList().filter(function(x){return x.botId+'|'+x.guildId===S.hoSel})[0];return g||null}
function hoLoadGuilds(){
  if(S.hoGuilds)return Promise.resolve(S.hoGuilds);
  return api('/api/admin/guild').then(function(j){S.hoGuilds=j;if(!S.hoSel&&j.guilds&&j.guilds.length)S.hoSel=j.guilds[0].botId+'|'+j.guilds[0].guildId;return j}).catch(function(e){S.hoError=(e&&e.message)||'liste des serveurs indisponible';return null})
}
function hoRun(exportOnly){
  var g=hoPick();if(!g){toast('Choisir un serveur');return}
  S.hoBusy=true;S.hoError='';S.hoMsg='';render();
  post('/api/admin/handover/'+(exportOnly?'export':'report'),{botId:g.botId,guildId:g.guildId}).then(function(j){
    S.hoBusy=false;
    if(exportOnly){S.hoMsg='Export pret : '+(j.filename||'passation.txt');S.hoExport=j.text||''}
    else{S.ho=j.report||null;S.hoExport=(j.report&&j.report.text)||''}
    render();
  }).catch(function(e){S.hoBusy=false;S.hoError=(e&&e.message)||'diagnostic indisponible';render()});
}
function hoExportFormat(fmt){
  var g=hoPick();if(!g){toast('Choisir un serveur');return}
  S.hoBusy=true;S.hoError='';S.hoMsg='';S.ho=null;render();
  post('/api/admin/handover/export',{botId:g.botId,guildId:g.guildId,format:fmt}).then(function(j){
    S.hoBusy=false;S.hoMsg='Export '+(fmt==='json'?'JSON':'Markdown')+' pret : '+(j.filename||'passation');S.hoExport=j.text||'';render();
  }).catch(function(e){S.hoBusy=false;S.hoError=(e&&e.message)||'export indisponible';render()});
}
function hoView(){
  var h=head('Passation staff','Diagnostic serveur borne : permissions, hierarchie, salons, Blacklist et IA BYOK');
  h+='<div class="card" style="margin-top:14px"><div class="row" style="gap:10px;align-items:flex-end">';
  h+='<label class="sub" style="flex:1">Serveur<br><select id="ho_srv" onchange="S.hoSel=this.value;S.ho=null;S.hoMsg=\'\'">';
  var list=hoGuildList();
  if(!list.length)h+='<option value="">aucun serveur disponible</option>';
  list.forEach(function(g){h+='<option value="'+hoEscape(g.botId+'|'+g.guildId)+'"'+(S.hoSel===g.botId+'|'+g.guildId?' selected':'')+'>'+hoEscape(g.guildName||g.name||g.guildId)+' - '+hoEscape(g.botName||g.botId)+'</option>'});
  h+='</select></label><button class="primary" onclick="hoRun(false)"'+(S.hoBusy?' disabled':'')+'>Generer le rapport</button><button onclick="hoRun(true)"'+(S.hoBusy?' disabled':'')+'>Exporter le texte</button><button onclick="hoExportFormat(\'json\')"'+(S.hoBusy?' disabled':'')+'>Exporter JSON</button><button onclick="hoExportFormat(\'markdown\')"'+(S.hoBusy?' disabled':'')+'>Exporter Markdown</button></div>';
  h+='<div class="sub" style="margin-top:8px">Lecture seule. Session et jeton CSRF exiges. Aucune cle ni token dans le rapport.</div></div>';
  if(S.hoError)h+='<div class="card sub" style="margin-top:12px">'+hoEscape(S.hoError)+'</div>';
  if(S.hoMsg)h+='<div class="card sub" style="margin-top:12px">'+hoEscape(S.hoMsg)+'</div>';
  if(S.hoExport&&!S.ho)h+='<div class="card" style="margin-top:14px"><h3>Export</h3><pre id="ho_txt">'+hoEscape(S.hoExport)+'</pre><div class="row" style="margin-top:8px"><button onclick="hoCopy()">Copier</button></div></div>';
  if(S.ho){
    var r=S.ho;
    h+='<div class="card" style="margin-top:14px"><h3>'+hoEscape(r.guild&&r.guild.name)+' <span>'+badge(r.ok?'ok':(r.partial?'partiel':'a corriger'),r.ok?'on':(r.partial?'warn':'off'))+'</span></h3>';
    h+='<div class="row">'+badge(((r.counts&&r.counts.ok)||0)+' ok','on')+badge(((r.counts&&r.counts.warn)||0)+' avertissement(s)','warn')+badge(((r.counts&&r.counts.fail)||0)+' echec(s)','off')+badge(((r.counts&&r.counts.unknown)||0)+' inconnu(s)','warn')+'</div>';
    h+='<div class="sub" style="margin-top:6px">Bot '+hoEscape(r.bot&&r.bot.name)+' - '+((r.guild&&r.guild.memberCount)||0)+' membre(s) - '+hoEscape(r.generatedAt)+'</div>';
    h+='<div class="tablewrap" style="margin-top:10px"><table><tr><th>Controle</th><th>Etat</th><th>Detail</th></tr>';
    (r.checks||[]).forEach(function(c){h+='<tr><td>'+hoEscape(c.label)+'</td><td>'+badge(c.etat,c.etat==='ok'?'on':(c.etat==='fail'?'off':'warn'))+'</td><td class="sub">'+hoEscape(c.detail)+(c.action?'<br><b>Action :</b> '+hoEscape(c.action):'')+'</td></tr>'});
    h+='</table></div></div>';
    h+='<div class="card" style="margin-top:14px"><h3>Export texte</h3><pre id="ho_txt">'+hoEscape(r.text)+'</pre><div class="row" style="margin-top:8px"><button onclick="hoCopy()">Copier</button></div></div>';
  }
  return h;
}
function hoCopy(){
  var el=document.getElementById('ho_txt');var text=el?el.textContent:(S.hoExport||'');
  if(!text){toast('Aucun rapport');return}
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(function(){toast('Rapport copie')}).catch(function(){toast('Copie impossible')})}
  else toast('Copie indisponible');
}
function hoBaseNav(){return nav()}
function hoBaseRender(){return render()}
function hoBaseRoute(){return route()}
hoBaseNav=nav;nav=function(){var html=hoBaseNav();var item='<a class="'+(S.tab==='handover'?'on':'')+'" href="#handover" onclick="toggleNav(false)">Passation</a>';return html.replace('</nav>',item+'</nav>')};
hoBaseRender=render;render=function(){
  if(S.tab==='handover'){
    var body=hoView();
    var app=document.getElementById('app');
    if(app)app.innerHTML='<div class="topbar"><button class="navtoggle" onclick="toggleNav(true)">\u2630 Menu</button><b class="t">n0mit GestionBot -Ext</b><span></span></div><div class="layout">'+nav()+'<main>'+body+'</main></div><div class="backdrop" id="navBackdrop" onclick="toggleNav(false)"></div><div id="toast" class="toast"></div>';
    return;
  }
  return hoBaseRender();
};
hoBaseRoute=route;route=function(){
  var tab=(location.hash||'#overview').slice(1).split('/')[0];
  if(tab==='handover'){S.tab='handover';S.arg='';render();toggleNav(false);hoLoadGuilds().then(function(){render()});return}
  return hoBaseRoute();
};
`;

/** V2-98 - vue admin du cycle de vie des extensions. */
export const EXTENSION_ADMIN_PANEL_JS = String.raw`
S.exl=null;S.exlGuilds=null;S.exlSel='';S.exlError='';S.exlMsg='';S.exlBusy=false;
function exlEsc(v){return esc(v==null?'':String(v))}
function exlList(){return (S.exlGuilds&&S.exlGuilds.guilds)||[]}
function exlPick(){return exlList().filter(function(g){return g.botId+'|'+g.guildId===S.exlSel})[0]||null}
function exlLoadGuilds(){
  if(S.exlGuilds)return Promise.resolve(S.exlGuilds);
  var initial=(S.ov&&S.ov.guilds)||null;
  if(initial){
    S.exlGuilds={guilds:initial.map(function(g){return {botId:g.botId,guildId:g.id,guildName:g.name,botName:g.botName}})};
    if(!S.exlSel&&S.exlGuilds.guilds.length)S.exlSel=S.exlGuilds.guilds[0].botId+'|'+S.exlGuilds.guilds[0].guildId;
    return Promise.resolve(S.exlGuilds);
  }
  return api('/api/overview').then(function(j){
    var guilds=(j.guilds||[]).map(function(g){return {botId:g.botId,guildId:g.id,guildName:g.name,botName:g.botName}});
    S.exlGuilds={guilds:guilds};
    if(!S.exlSel&&guilds.length)S.exlSel=guilds[0].botId+'|'+guilds[0].guildId;
    return S.exlGuilds;
  }).catch(function(e){S.exlError=(e&&e.message)||'serveurs indisponibles';return null})
}
function exlLoad(){
  var g=exlPick();if(!g){S.exlError='Aucun serveur selectionne';render();return}
  S.exlBusy=true;S.exlError='';render();
  api('/api/admin/extensions?botId='+encodeURIComponent(g.botId)+'&guildId='+encodeURIComponent(g.guildId)).then(function(j){
    S.exl=j.entries||[];S.exlBusy=false;render();
  }).catch(function(e){S.exlBusy=false;S.exlError=(e&&e.message)||'extensions indisponibles';render()});
}
function exlAct(action,id,extra){
  var g=exlPick();if(!g)return;
  S.exlBusy=true;S.exlError='';S.exlMsg='';render();
  var body={botId:g.botId,guildId:g.guildId,action:action,id:id};
  if(extra)for(var k in extra)body[k]=extra[k];
  post('/api/admin/extensions/action',body).then(function(j){
    S.exl=j.entries||S.exl;S.exlBusy=false;S.exlMsg=j.message||'Action effectuee';render();
  }).catch(function(e){S.exlBusy=false;S.exlError=(e&&e.message)||'action refusee';render()});
}
function exlInstall(){
  var s=document.getElementById('exl_add');if(!s||!s.value){toast('Choisir une extension');return}
  exlAct('install',s.value,{plan:'free'});
}
function exlView(){
  var h=head('Cycle des extensions','Activer, desactiver, ajouter, retirer ou marquer indisponible, avec audit');
  h+='<div class="card" style="margin-top:14px"><div class="row" style="gap:10px;align-items:flex-end">';
  h+='<label class="sub" style="flex:1">Serveur<br><select id="exl_srv" onchange="S.exlSel=this.value;S.exl=null;exlLoad()">';
  var list=exlList();if(!list.length)h+='<option value="">aucun serveur</option>';
  list.forEach(function(g){h+='<option value="'+exlEsc(g.botId+'|'+g.guildId)+'"'+(S.exlSel===g.botId+'|'+g.guildId?' selected':'')+'>'+exlEsc(g.guildName||g.name||g.guildId)+' - '+exlEsc(g.botName||g.botId)+'</option>'});
  h+='</select></label><button onclick="exlLoad()"'+(S.exlBusy?' disabled':'')+'>Charger</button></div>';
  h+='<div class="sub" style="margin-top:8px">Extensions socle protegees : activation possible, suppression et statut indisponible refuses. Session et CSRF exiges.</div></div>';
  if(S.exlError)h+='<div class="card sub" style="margin-top:12px">'+exlEsc(S.exlError)+'</div>';
  if(S.exlMsg)h+='<div class="card sub" style="margin-top:12px">'+exlEsc(S.exlMsg)+'</div>';
  if(S.exl){
    var avail=(S.exl||[]).filter(function(e){return e.status==='available'&&!e.installed});
    h+='<div class="card" style="margin-top:14px"><h3>Ajouter une extension</h3><div class="row"><select id="exl_add" style="flex:1">';
    if(!avail.length)h+='<option value="">aucune extension disponible</option>';
    avail.forEach(function(e){h+='<option value="'+exlEsc(e.id)+'">'+exlEsc(e.name)+'</option>'});
    h+='</select><button class="primary" onclick="exlInstall()"'+(S.exlBusy||!avail.length?' disabled':'')+'>Ajouter</button></div></div>';
    h+='<div class="card" style="margin-top:14px"><h3>Extensions du serveur <span>'+badge((S.exl||[]).length+' extension(s)','')+'</span></h3><div class="tablewrap"><table><tr><th>Extension</th><th>Statut</th><th>Sante</th><th>Actions</th></tr>';
    (S.exl||[]).forEach(function(e){
      var st=e.unavailable?'indisponible':(e.active?'active':(e.installed?'desactivee':e.status));
      h+='<tr><td><b>'+exlEsc(e.name)+'</b><div class="sub mono">'+exlEsc(e.id)+'</div>'+(e.protected?'<div class="sub">socle protege</div>':'')+'</td>';
      h+='<td>'+badge(st,e.unavailable?'warn':(e.active?'on':'off'))+'</td><td class="sub">'+exlEsc(e.health&&e.health.label)+'</td><td><div class="row">';
      if(e.installed)h+='<button onclick="exlAct(\'toggle\',\''+exlEsc(e.id)+'\',{enabled:'+(!e.active)+'})"'+(S.exlBusy?' disabled':'')+'>'+(e.active?'Desactiver':'Activer')+'</button>';
      if(e.status==='available'&&!e.installed)h+='<button class="primary" onclick="exlAct(\'install\',\''+exlEsc(e.id)+'\',{plan:\'free\'})"'+(S.exlBusy?' disabled':'')+'>Installer</button>';
      if(!e.protected)h+='<button onclick="exlAct(\'unavailable\',\''+exlEsc(e.id)+'\',{unavailable:'+(!e.unavailable)+'})"'+(S.exlBusy?' disabled':'')+'>'+(e.unavailable?'Remettre':'Indisponible')+'</button>';
      if(!e.protected&&e.status!=='installed_default')h+='<button class="danger" onclick="exlAct(\'remove\',\''+exlEsc(e.id)+'\')"'+(S.exlBusy?' disabled':'')+'>Supprimer</button>';
      h+='</div></td></tr>';
    });
    h+='</table></div></div>';
  }
  return h;
}
function exlBaseNav(){return nav()}
function exlBaseRender(){return render()}
function exlBaseRoute(){return route()}
exlBaseNav=nav;nav=function(){var html=exlBaseNav();var item='<a class="'+(S.tab==='exlifecycle'?'on':'')+'" href="#exlifecycle" onclick="toggleNav(false)">Cycle extensions</a>';return html.replace('</nav>',item+'</nav>')};
exlBaseRender=render;render=function(){
  if(S.tab==='exlifecycle'){
    var app=document.getElementById('app');
    if(app)app.innerHTML='<div class="topbar"><button class="navtoggle" onclick="toggleNav(true)">\u2630 Menu</button><b class="t">n0mit GestionBot -Ext</b><span></span></div><div class="layout">'+nav()+'<main>'+exlView()+'</main></div><div class="backdrop" id="navBackdrop" onclick="toggleNav(false)"></div><div id="toast" class="toast"></div>';
    return;
  }
  return exlBaseRender();
};
exlBaseRoute=route;route=function(){
  var tab=(location.hash||'#overview').slice(1).split('/')[0];
  if(tab==='exlifecycle'){S.tab='exlifecycle';S.arg='';render();toggleNav(false);exlLoadGuilds().then(function(){exlLoad()});return}
  return exlBaseRoute();
};
`;

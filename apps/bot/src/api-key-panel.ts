/**
 * V2-99 - vue admin du coffre de cles API (rotation, revocation, derniers tests).
 * Aucun secret n est jamais reaffiche dans le panneau.
 */
export const API_KEY_PANEL_JS = String.raw`
S.ak=null;S.akG=null;S.akSel='';S.akErr='';S.akMsg='';S.akBusy=false;
function akEsc(v){return esc(v==null?'':String(v))}
function akList(){return (S.akG&&S.akG.guilds)||[]}
function akPick(){return akList().filter(function(g){return g.botId+'|'+g.guildId===S.akSel})[0]||null}
function akLoadGuilds(){
  if(S.akG)return Promise.resolve(S.akG);
  var initial=(S.ov&&S.ov.guilds)||null;
  if(initial){
    S.akG={guilds:initial.map(function(g){return {botId:g.botId,guildId:g.id,guildName:g.name,botName:g.botName}})};
    if(!S.akSel&&S.akG.guilds.length)S.akSel=S.akG.guilds[0].botId+'|'+S.akG.guilds[0].guildId;
    return Promise.resolve(S.akG);
  }
  return api('/api/overview').then(function(j){
    var guilds=(j.guilds||[]).map(function(g){return {botId:g.botId,guildId:g.id,guildName:g.name,botName:g.botName}});
    S.akG={guilds:guilds};
    if(!S.akSel&&guilds.length)S.akSel=guilds[0].botId+'|'+guilds[0].guildId;
    return S.akG;
  }).catch(function(e){S.akErr=(e&&e.message)||'serveurs indisponibles';return null})
}
function akLoad(){
  var g=akPick();if(!g){S.akErr='Aucun serveur selectionne';render();return}
  S.akBusy=true;S.akErr='';render();
  api('/api/admin/api-keys?botId='+encodeURIComponent(g.botId)+'&guildId='+encodeURIComponent(g.guildId)).then(function(j){
    S.ak=j;S.akBusy=false;render();
  }).catch(function(e){S.akBusy=false;S.akErr=(e&&e.message)||'coffre de cles indisponible';render()});
}
function akAfter(j,msg){S.akBusy=false;S.akMsg=msg||'Action effectuee';if(j&&j.state)S.ak=j.state;render()}
function akRotate(target){
  var g=akPick();if(!g)return;
  var input=document.getElementById(target==='ai'?'ak_ai_key':'ak_bl_key');
  var value=input?String(input.value||'').trim():'';
  if(!value){toast('Saisir la nouvelle cle');return}
  S.akBusy=true;S.akErr='';S.akMsg='';render();
  post('/api/admin/api-keys/validate',{botId:g.botId,guildId:g.guildId,target:target,apiKey:value}).then(function(v){
    if(!v||v.valid!==true){S.akBusy=false;S.akErr=(v&&v.error)||'Format de cle invalide';render();return null}
    if(!confirm('Remplacer la cle '+target+' pour ce serveur ? L ancienne sera immediatement remplacee.')){S.akBusy=false;render();return null}
    return post('/api/admin/api-keys/rotate',{botId:g.botId,guildId:g.guildId,target:target,apiKey:value,confirm:true}).then(function(j){akAfter(j,'Cle '+target+' remplacee (masquee : '+(j&&j.keyMasked?j.keyMasked:'****')+')')});
  }).catch(function(e){S.akBusy=false;S.akErr=(e&&e.message)||'rotation refusee';render()});
}
function akRevoke(target){
  var g=akPick();if(!g)return;
  if(!confirm('Revoquer la cle '+target+' ? Sans cle, l API correspondante est coupee.'))return;
  S.akBusy=true;S.akErr='';S.akMsg='';render();
  post('/api/admin/api-keys/revoke',{botId:g.botId,guildId:g.guildId,target:target,confirm:true}).then(function(j){akAfter(j,'Cle '+target+' revoquee')}).catch(function(e){S.akBusy=false;S.akErr=(e&&e.message)||'revocation refusee';render()});
}
function akWhen(t){if(!t)return '<span class="sub">aucun test enregistre</span>';return '<span class="badge '+(t.ok?'ok':'bad')+'">'+(t.ok?'OK':'echec')+'</span> <span class="sub">'+akEsc(t.at)+'</span><div class="sub">'+akEsc(t.summary)+'</div>'}
function akHyg(h){
  if(!h)return '';
  var cls=h.status==='expired'?'bad':(h.status==='warn'?'warn':(h.status==='ok'?'ok':''));
  var lbl=h.status==='expired'?'expiree':(h.status==='warn'?'a renouveler':(h.status==='ok'?'recente':(h.status==='missing'?'absente':'inconnue')));
  var parts=[];
  if(h.ageDays!=null)parts.push(h.ageDays+' j');
  if(h.expiresInDays!=null)parts.push('expire dans '+h.expiresInDays+' j');
  var fmt=h.formatValid===true?'format valide':(h.formatValid===false?'format invalide':'format non verifie');
  return '<div class="sub" style="margin-top:6px">Anciennete : <span class="badge '+cls+'">'+akEsc(lbl)+'</span> '+akEsc(parts.length?parts.join(' | ')+' | '+fmt:fmt)+'<br>'+akEsc(h.message||'')+' - '+akEsc(h.formatMessage||'')+'</div>';
}
function akView(){
  var h=head('Cles API','Rotation, revocation et derniers tests IA / Blacklist, toujours masques');
  h+='<div class="card" style="margin-top:14px"><div class="row" style="gap:10px;align-items:flex-end">';
  h+='<label class="sub" style="flex:1">Serveur<br><select id="ak_srv" onchange="S.akSel=this.value;S.ak=null;akLoad()">';
  var list=akList();if(!list.length)h+='<option value="">aucun serveur</option>';
  list.forEach(function(g){h+='<option value="'+akEsc(g.botId+'|'+g.guildId)+'"'+(S.akSel===g.botId+'|'+g.guildId?' selected':'')+'>'+akEsc(g.guildName||g.name||g.guildId)+' - '+akEsc(g.botName||g.botId)+'</option>'});
  h+='</select></label><button onclick="akLoad()"'+(S.akBusy?' disabled':'')+'>Charger</button></div>';
  h+='<div class="sub" style="margin-top:8px">Session et CSRF exiges. Le secret saisi n est jamais reaffiche : seuls 4 derniers caracteres masques sont renvoyes. Chaque action est auditee.</div></div>';
  if(S.akErr)h+='<div class="card sub" style="margin-top:12px">'+akEsc(S.akErr)+'</div>';
  if(S.akMsg)h+='<div class="card sub" style="margin-top:12px">'+akEsc(S.akMsg)+'</div>';
  if(S.ak){
    var a=S.ak.ai||{};var b=S.ak.blacklist||{};
    h+='<div class="card" style="margin-top:14px"><h3>Assistant IA <span class="sub">BYOK</span></h3>';
    h+='<div class="sub">'+(a.configured?'cle configuree : <b class="mono">'+akEsc(a.keyMasked||'****')+'</b>':'aucune cle configuree')+' | fournisseur '+akEsc(a.provider||'-')+' | '+(a.active?'active':'inactive')+'</div>';h+=akHyg(a.hygiene);
    h+='<div class="row" style="margin-top:10px"><input id="ak_ai_key" type="password" autocomplete="new-password" placeholder="Nouvelle cle IA (ex. gsk_...)" style="flex:1"><button class="primary" onclick="akRotate(\'ai\')"'+(S.akBusy?' disabled':'')+'>Remplacer la cle IA</button><button class="danger" onclick="akRevoke(\'ai\')"'+(S.akBusy?' disabled':'')+'>Revoquer</button></div></div>';
    h+='<div class="card" style="margin-top:14px"><h3>Blacklist <span class="sub">API externe</span></h3>';
    h+='<div class="sub">'+(b.configured?'cle du coffre configuree : <b class="mono">'+akEsc(b.keyMasked||'****')+'</b>':'aucune cle en coffre (la cle d environnement s applique si elle existe)')+'</div>';h+=akHyg(b.hygiene);
    h+='<div class="row" style="margin-top:10px"><input id="ak_bl_key" type="password" autocomplete="new-password" placeholder="Nouvelle cle Blacklist (24 caracteres min.)" style="flex:1"><button class="primary" onclick="akRotate(\'blacklist\')"'+(S.akBusy?' disabled':'')+'>Remplacer la cle Blacklist</button><button class="danger" onclick="akRevoke(\'blacklist\')"'+(S.akBusy?' disabled':'')+'>Revoquer</button></div></div>';
    var t=(S.ak.lastTests||{});
    h+='<div class="card" style="margin-top:14px"><h3>Derniers tests API</h3><div class="tablewrap"><table><tr><th>Cible</th><th>Resultat</th></tr>';
    h+='<tr><td><b>IA BYOK</b></td><td>'+akWhen(t.ai)+'</td></tr>';
    h+='<tr><td><b>Blacklist</b></td><td>'+akWhen(t.blacklist)+'</td></tr>';
    h+='</table></div><div class="sub" style="margin-top:6px">Enregistres par les boutons Tester IA et Tester Blacklist du panneau extensions Discord.</div></div>';
  }
  return h;
}
function akBaseNav(){return nav()}
function akBaseRender(){return render()}
function akBaseRoute(){return route()}
akBaseNav=nav;nav=function(){var html=akBaseNav();var item='<a class="'+(S.tab==='apikeys'?'on':'')+'" href="#apikeys" onclick="toggleNav(false)">Cles API</a>';return html.replace('</nav>',item+'</nav>')};
akBaseRender=render;render=function(){
  if(S.tab==='apikeys'){
    var app=document.getElementById('app');
    if(app)app.innerHTML='<div class="topbar"><button class="navtoggle" onclick="toggleNav(true)">\u2630 Menu</button><b class="t">n0mit GestionBot -Ext</b><span></span></div><div class="layout">'+nav()+'<main>'+akView()+'</main></div><div class="backdrop" id="navBackdrop" onclick="toggleNav(false)"></div><div id="toast" class="toast"></div>';
    return;
  }
  return akBaseRender();
};
akBaseRoute=route;route=function(){
  var tab=(location.hash||'#overview').slice(1).split('/')[0];
  if(tab==='apikeys'){S.tab='apikeys';S.arg='';render();toggleNav(false);akLoadGuilds().then(function(){akLoad()});return}
  return akBaseRoute();
};
`;

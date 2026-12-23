/** V2-102 - vue Audit admin : filtre borne par action, statut et recherche. */
export const AUDIT_FILTER_PANEL_JS = String.raw`
S.aud=null;S.audError='';S.audBusy=false;S.audAction='';S.audStatus='all';S.audQ='';
function audEscape(v){return esc(v==null?'':String(v))}
function audUrl(){
  var p=['limit=50'];
  if(S.audAction)p.push('action='+encodeURIComponent(S.audAction));
  if(S.audStatus&&S.audStatus!=='all')p.push('status='+encodeURIComponent(S.audStatus));
  if(S.audQ)p.push('q='+encodeURIComponent(S.audQ));
  return '/api/pilotage/audit?'+p.join('&');
}
function audLoad(){
  S.audBusy=true;S.audError='';render();
  api(audUrl()).then(function(j){S.audBusy=false;S.aud=j||null;render()}).catch(function(e){S.audBusy=false;S.audError=(e&&e.message)||'audit indisponible';render()});
}
function audApply(){
  var a=document.getElementById('aud_action'),s=document.getElementById('aud_status'),q=document.getElementById('aud_q');
  S.audAction=a?String(a.value||'').trim().slice(0,40):'';
  S.audStatus=s?String(s.value||'all'):'all';
  S.audQ=q?String(q.value||'').trim().slice(0,80):'';
  audLoad();
}
function audOutcomeBadge(v){
  var s=String(v||'inconnu');
  var cls=(s==='succeeded'||s==='success'||s==='allowed')?'on':((s==='denied'||s==='failed'||s==='error')?'off':'warn');
  return badge(s,cls);
}
function audView(){
  var h=head('Audit administrateur','Historique filtre et borne : action, statut et recherche');
  h+='<div class="card" style="margin-top:14px"><div class="row" style="gap:10px;align-items:flex-end">';
  h+='<label class="sub" style="flex:1">Action<br><input id="aud_action" maxlength="40" placeholder="ex. command, key, extension" value="'+audEscape(S.audAction)+'"></label>';
  h+='<label class="sub">Statut<br><select id="aud_status">';
  [['all','tous'],['succeeded','succes'],['denied','refuse'],['failed','echec'],['info','info']].forEach(function(x){
    h+='<option value="'+x[0]+'"'+(S.audStatus===x[0]?' selected':'')+'>'+x[1]+'</option>';
  });
  h+='</select></label><label class="sub" style="flex:2">Recherche<br><input id="aud_q" maxlength="80" placeholder="cible, acteur, detail" value="'+audEscape(S.audQ)+'"></label>';
  h+='<button class="primary" onclick="audApply()"'+(S.audBusy?' disabled':'')+'>Filtrer</button></div>';
  h+='<div class="sub" style="margin-top:8px">Filtre serveur borne a 50 entrees. Aucun jeton ni secret affiche.</div></div>';
  if(S.audError)h+='<div class="card sub" style="margin-top:12px">'+audEscape(S.audError)+'</div>';
  var j=S.aud;
  if(!j)return h+'<div class="card sub" style="margin-top:12px">'+(S.audBusy?'Chargement de l audit...':'Aucune donnee d audit chargee.')+'</div>';
  var entries=Array.isArray(j.entries)?j.entries:[];
  var f=j.filters||{};
  h+='<div class="card" style="margin-top:12px"><div class="row">'+badge(entries.length+' affichee(s)','')+badge((j.totalBeforeFilter!=null?j.totalBeforeFilter:0)+' avant filtre','')+badge('limite '+(f.limit||50),'')+(j.persistentAvailable===false?badge('base indisponible','warn'):badge('base ok','on'))+'</div>';
  if(!entries.length)h+='<div class="sub" style="margin-top:8px">Aucune entree ne correspond aux filtres.</div>';
  else{
    h+='<div class="tablewrap" style="margin-top:8px"><table><tr><th>Quand</th><th>Action</th><th>Statut</th><th>Cible</th><th>Acteur</th><th>Detail</th></tr>';
    entries.forEach(function(e){
      h+='<tr><td class="sub">'+audEscape(dt(e.at))+'</td><td class="mono">'+audEscape(e.action||'-')+'<div class="sub">'+audEscape(e.source||'')+'</div></td><td>'+audOutcomeBadge(e.outcome||e.status)+'</td><td>'+audEscape(e.target||'-')+(e.guildId?'<div class="sub mono">'+audEscape(e.guildId)+'</div>':'')+'</td><td class="sub mono">'+audEscape(e.actorId||e.actor||'-')+'</td><td class="sub">'+audEscape(e.detail||'-')+'</td></tr>';
    });
    h+='</table></div>';
  }
  return h+'</div>';
}
var audBaseNav=nav;nav=function(){
  var html=audBaseNav();
  var item='<a class="'+(S.tab==='audit'?'on':'')+'" href="#audit" onclick="toggleNav(false)">Audit</a>';
  return html.replace('</nav>',item+'</nav>');
};
var audBaseRender=render;render=function(){
  if(S.tab==='audit'){
    var body=audView();
    var app=document.getElementById('app');
    if(app)app.innerHTML='<div class="topbar"><button class="navtoggle" onclick="toggleNav(true)">\u2630 Menu</button><b class="t">n0mit GestionBot -Ext</b><span></span></div><div class="layout">'+nav()+'<main>'+body+'</main></div><div class="backdrop" id="navBackdrop" onclick="toggleNav(false)"></div><div id="toast" class="toast"></div>';
    return;
  }
  return audBaseRender();
};
var audBaseRoute=route;route=function(){
  var tab=(location.hash||'#overview').slice(1).split('/')[0];
  if(tab==='audit'){S.tab='audit';S.arg='';render();toggleNav(false);audLoad();return}
  return audBaseRoute();
};
`;

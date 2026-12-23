import { readManagerClientConfig } from '../../lib/env';
import { fetchManagerHealth } from '../../lib/manager-client';
import { buildHealthCenter } from '../../lib/health-center';

export const dynamic = 'force-dynamic';

function badgeClass(level: string): string {
  if (level === 'critical') return 'badge badge-critical';
  if (level === 'warn') return 'badge badge-warn';
  return 'badge badge-ok';
}

/** Centre de sante et d'incidents, lecture seule. Aucune action n'est offerte ici. */
export default async function SantePage() {
  const cfg = readManagerClientConfig(process.env);
  let health: unknown = null;
  let erreur: string | null = null;
  if (cfg.ok && cfg.config) {
    try {
      health = await fetchManagerHealth(cfg.config.baseUrl, cfg.config.apiKey);
    } catch {
      erreur = 'Appel au manager impossible.';
    }
  } else {
    erreur = 'Panneau non configure.';
  }
  const view = buildHealthCenter({ health });

  return (
    <main className="sante">
      <h1>Centre de sante et incidents</h1>
      <p className="lecture-seule">Lecture seule : cette page ne modifie rien.</p>
      <p className={badgeClass(view.status)}>{view.headline}</p>
      {erreur ? <p className="erreur">{erreur}</p> : null}
      <dl>
        <dt>Version</dt>
        <dd>{view.service.version ?? 'inconnue'}</dd>
        <dt>Revision</dt>
        <dd>{view.service.revision ?? 'inconnue'}</dd>
        <dt>Latence</dt>
        <dd>{view.service.pingMs === null ? 'inconnue' : String(view.service.pingMs) + ' ms'}</dd>
        <dt>Demarrage a froid</dt>
        <dd>{view.latency.coldStart ? 'oui' : 'non'}</dd>
        <dt>Modules</dt>
        <dd>{String(view.modules.total) + ' charges, ' + String(view.modules.cut) + ' coupes'}</dd>
        <dt>Commandes slash</dt>
        <dd>
          {view.slash.available === null
            ? 'inconnues'
            : String(view.slash.available) + ' / ' + String(view.slash.unique) + ' / ' + String(view.slash.ignored)}
        </dd>
        <dt>Emojis Lucide</dt>
        <dd>{view.emojis.synced === null ? 'inconnus' : String(view.emojis.synced) + ' / ' + String(view.emojis.expected)}</dd>
      </dl>
      <h2>Incidents</h2>
      {view.incidents.length === 0 ? (
        <p>Aucun incident detecte.</p>
      ) : (
        <ul>
          {view.incidents.map((incident) => (
            <li key={incident.id}>
              <span className={badgeClass(incident.severity === 'critical' ? 'critical' : incident.severity === 'warning' ? 'warn' : 'ok')}>
                {incident.severity}
              </span>
              <strong>{incident.title}</strong> {incident.detail}
            </li>
          ))}
        </ul>
      )}
      <h2>Historique des deploiements</h2>
      {view.deployments.length === 0 ? (
        <p>Historique non branche sur cette page.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Deploiement</th>
              <th>Commit</th>
              <th>Etat</th>
              <th>Duree</th>
            </tr>
          </thead>
          <tbody>
            {view.deployments.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.id}</td>
                <td>{entry.commit ?? 'inconnu'}</td>
                <td>{entry.status}</td>
                <td>{entry.durationSec === null ? 'inconnue' : String(entry.durationSec) + ' s'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

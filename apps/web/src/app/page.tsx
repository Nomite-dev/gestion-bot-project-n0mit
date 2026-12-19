export default function HomePage() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 32, lineHeight: 1.5 }}>
      <h1>Nomite Web</h1>
      <p>Console web et contrat API du bot Discord Nomite.</p>
      <ul>
        <li><code>GET /api/health</code> — santé de l’application</li>
        <li><code>GET /api/oauth/start</code> — démarrage OAuth2 avec PKCE</li>
        <li><code>GET /api/oauth/callback</code> — retour OAuth2 et échange du code</li>
        <li><code>GET /api/manager/health</code> — santé du manager bot</li>
      </ul>
    </main>
  );
}

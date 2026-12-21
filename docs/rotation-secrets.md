# Rotation des secrets et ré-chiffrement

Ce document décrit la rotation de ADMIN_TOKEN et BOT_ENCRYPTION_KEY sans exposer de valeur dans le dépôt, les journaux ou une conversation. Utiliser uniquement les variables d'environnement de Render ou un shell d'administration protégé.

## 1. Rotation de ADMIN_TOKEN

1. Générer une nouvelle valeur aléatoire : `openssl rand -hex 32`.
2. Dans Render, service `nomite-bot`, onglet Environment, remplacer `ADMIN_TOKEN` par la nouvelle valeur. Ne jamais coller la valeur dans un ticket ou un chat.
3. Redéployer le service (le changement de variable déclenche un déploiement). Toutes les sessions en mémoire du panneau sont invalidées et les anciennes clés `x-admin-token` sont refusées.
4. Vérifier `GET /health` (200, ok:true) puis se reconnecter au panneau avec la nouvelle clé. Contrôler les journaux : aucun secret en clair, uniquement des refus 401 attendus pour l'ancienne clé.
5. Conserver l'ancienne valeur désactivée pendant la fenêtre de vérification, puis la détruire dans le gestionnaire de mots de passe.

## 2. Rotation de BOT_ENCRYPTION_KEY (ré-chiffrement)

La clé chiffre les tokens Discord stockés dans `Bot.tokenEncrypted` avec AES-256-GCM. Changer la clé sans ré-chiffrer rendrait les bots existants illisibles.

1. Sauvegarder la base (dump chiffré hors dépôt) et vérifier l'état des bots.
2. Générer une nouvelle clé `openssl rand -hex 32`. Conserver temporairement l'ancienne clé et la nouvelle uniquement dans un environnement d'administration protégé, jamais dans le dépôt.
3. Lancer un script d'administration ponctuel avec `OLD_BOT_ENCRYPTION_KEY` et `NEW_BOT_ENCRYPTION_KEY` en variables d'environnement. Le script déchiffre chaque token avec l'ancienne clé, chiffre avec la nouvelle et met à jour la ligne :

```ts
import { PrismaClient } from '@prisma/client';
import { decryptSecret, encryptSecret } from '@nomite/core';

const prisma = new PrismaClient();
const oldKey = process.env.OLD_BOT_ENCRYPTION_KEY;
const newKey = process.env.NEW_BOT_ENCRYPTION_KEY;
if (!oldKey || !newKey) throw new Error('Cles de rotation manquantes');

for (const bot of await prisma.bot.findMany({ where: { tokenEncrypted: { not: null } } })) {
  const token = decryptSecret(bot.tokenEncrypted!, oldKey);
  await prisma.bot.update({ where: { id: bot.id }, data: { tokenEncrypted: encryptSecret(token, newKey) } });
}
await prisma.$disconnect();
```

4. Vérifier que chaque ligne a été mise à jour sans journaliser les tokens. En cas d'erreur, restaurer le dump ou relancer le script de façon idempotente avec l'ancienne clé tant que la valeur Render n'a pas changé.
5. Dans Render, remplacer `BOT_ENCRYPTION_KEY` par la nouvelle valeur, puis redéployer. Vérifier `GET /health` et la reprise des bots (aucune erreur de déchiffrement).
6. Après validation, supprimer les variables temporaires OLD/NEW et l'ancienne clé du gestionnaire de secrets.

## 3. Contrôles obligatoires

- `GET /health` répond 200 avec `ok:true`.
- Les journaux ne contiennent ni token Discord, ni `ADMIN_TOKEN`, ni `BOT_ENCRYPTION_KEY`, ni clé partenaire en clair.
- Une connexion au panneau avec la nouvelle clé fonctionne et l'ancienne est refusée.
- Les bots se reconnectent après rotation de BOT_ENCRYPTION_KEY.
- Toute rotation est consignée avec date, opérateur et résultat, sans valeur de secret.

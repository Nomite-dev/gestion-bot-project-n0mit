# Pont opt-in n0mit SchoolBot (HMAC)

## Objet

Relier une instance n0mit SchoolBot au service n0mit GestionBot pour deux usages
uniquement : **remonter l'etat d'instance** et **transmettre des syntheses d'incidents**
a la revue staff. Le pont est **desactive par defaut** : sans opt-in explicite et sans
secret partage, aucune route n'est active et les reponses sont `503`.

## Activation (Render)

| Variable | Role | Defaut |
| --- | --- | --- |
| `SCHOOLBOT_BRIDGE_ENABLED` | Opt-in explicite (`true` ou `1`) | absent = desactive |
| `SCHOOLBOT_BRIDGE_HMAC_SECRET` | Secret HMAC partage, **32 caracteres minimum** | absent = desactive |
| `SCHOOLBOT_BRIDGE_MAX_SKEW_SECONDS` | Fenetre temporelle toleree (bornee 30 s a 15 min) | 300 |

Le secret n'est jamais journalise, jamais renvoye et jamais stocke en base. Aucun jeton
Discord n'est accepte par ce pont : la seule authentification est le HMAC.

## Routes

Prefixe : `/api/schoolbot/v1`

| Methode | Route | Effet |
| --- | --- | --- |
| `GET` | `/ping` | Statut du pont (protocol, active, configured, skew), sans secret |
| `POST` | `/status` (alias `/instance-status`) | Etat d'instance borne et masque, retourne au client |
| `POST` | `/incident` (alias `/incidents`) | Synthese d'incidents pour revue staff |

Toute autre route du prefixe repond `404`, tout chemin hors prefixe aussi.

## Signature

En-tetes obligatoires :

- `X-SchoolBot-Timestamp` : epoch en secondes (10 chiffres) ou millisecondes (13)
- `X-SchoolBot-Nonce` : 16 a 96 caracteres `[A-Za-z0-9_-]`
- `X-SchoolBot-Signature` : HMAC-SHA256 hexadecimal (64 caracteres)
- `X-SchoolBot-Instance` : optionnel, utilise comme repli d'identification

Chaine canonique signee :

```
METHODE\n
CHEMIN\n
TIMESTAMP\n
NONCE\n
SHA256(corps brut)
```

Puis `HMAC-SHA256(secret, chaine canonique)` en hexadecimal minuscule.

## Anti-rejeu et bornes

- horodatage hors fenetre : `401` (`reason: timestamp`)
- nonce deja vu : `409` (`reason: replay`), conservation 10 minutes, 2000 nonces max
- corps superieur a 32 Kio : `413`
- JSON invalide ou non-objet : `400`

## Interdits absolus

Aucun secret, mot de passe, code d'envoi ou jeton ne doit etre stocke ni retransmis.
Les champs dont le nom contient `password`, `pwd`, `send_code`/`sendCodes`, `otp`, `token`,
`secret`, `hmac`, `api_key`, `authorization`, `cookie`, `credential`, `session`,
`licence`, `private_key` ou `salt` sont **retires** avant tout usage ; seuls leurs
**noms** sont renvoyes dans `droppedFields`, jamais leurs valeurs. Les valeurs libres sont
masquees (licences `NT-*`, jetons longs, `cle=valeur`), les identifiants sont reduits a
`…1234`, et les mentions `<#…>` / `<@…>` sont conservees.

## Apercu Discord

La synthese est preparee en texte Components V2 (`buildComponentsV2TextPayload`) quand V2
est disponible, avec un **repli embed** identique en contenu sinon. Le texte reste sous
3800 caracteres, sans marqueur interne `V2-*`.

## Non couvert

- rendu visuel Discord reel (aucun envoi dans un salon par ce pont),
- rotation automatique du secret (rotation manuelle : changer la variable puis redeployer),
- file d'attente persistante des incidents (la synthese est transmise au staff a la reception).

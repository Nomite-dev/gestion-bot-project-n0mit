# Release 0.4.0 - cycle V2-91 a V2-102

Date : 2026-12-23

Cette release clot le cycle V2-91 a V2-102 et fixe la version applicative a 0.4.0.

- V2-91 : assistant IA opt-in BYOK, garde-fous et validation staff.
- V2-92 : execution bornee des propositions approuvees et memoire courte des mentions.
- V2-93 : triage prive des tickets a l ouverture et journal detaille EXECUTED / DENIED / FAILED.
- V2-94 / V2-96 : quotas journaliers de requetes et de tokens, persistance dans module_settings.
- V2-95 : nettoyage ?help et aide bornee.
- V2-98 / V2-99 / V2-100 : cycle de vie des extensions, coffre API, masquage, anciennete et pre-validation.
- V2-101 : slash-report borne des 23 commandes ignorees, alias conserves.
- V2-102 : export JSON/Markdown de passation sans secret (session + CSRF) et filtre d audit admin.

Invariants conserves : 25 migrations, slash 435 / 223 / 23, version 0.4.0, aucun secret.
